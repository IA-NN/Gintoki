import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { and, eq } from "drizzle-orm";
import { MeetingTurnOutput, ModeratorPick } from "@avo/contracts";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { db } from "../../db/client.js";
import { roomParticipants, rooms } from "../../db/schema/index.js";
import { publish } from "../../realtime/publisher.js";
import { createProposedTasks } from "../../services/tasks.js";
import { buildSystemPrompt, historyToMessages, renderProtocol } from "../context.js";
import { getLlm } from "../llm/index.js";
import { chatJson, sumUsage } from "../llm/json.js";
import { formatMemories, saveMemory, searchMemories } from "../memory/index.js";
import { getAgentsByIds, loadOfficeContext, type AgentProfile, type OfficeContext } from "../registry.js";
import { completeMessage, createStreamingMessage, finishRun, setAgentStatus, startRun } from "../runtime.js";
import { loadRoomHistory, memberName, nameMaps } from "./common.js";

/**
 * Meeting Room: PM (moderator) membuka rapat, lalu setiap putaran moderator
 * memilih pembicara berikutnya sampai keputusan cukup jelas atau batas putaran
 * tercapai. PM menutup dengan ringkasan, keputusan, dan usulan tugas (proposed).
 * Pesan pengguna yang masuk di tengah rapat otomatis terbaca karena riwayat
 * dimuat ulang dari DB setiap giliran.
 */
const State = Annotation.Root({
  roomId: Annotation<string>,
  workspaceId: Annotation<string>,
  requestedBy: Annotation<string>,
  title: Annotation<string>,
  topic: Annotation<string>,
  maxRounds: Annotation<number>,
  office: Annotation<OfficeContext>,
  moderator: Annotation<AgentProfile>,
  participants: Annotation<AgentProfile[]>,
  round: Annotation<number>,
  spoken: Annotation<string[]>,
  nextSpeakerId: Annotation<string | null>,
  handoffTo: Annotation<string | null>,
  turns: Annotation<number>,
  stopped: Annotation<boolean>,
});
type S = typeof State.State;

const HISTORY_LIMIT = 40;

/** Satu giliran bicara: memanggil agen dalam mode meeting dan menyimpan pesannya. */
async function speak(s: S, agent: AgentProfile, instruction: string, round: number) {
  const { runId, startedAt } = await startRun({ agent, trigger: "meeting_turn", roomId: s.roomId });
  await setAgentStatus(agent, "thinking", `Bicara di rapat: ${s.title}`);
  const msg = await createStreamingMessage({ workspaceId: s.workspaceId, roomId: s.roomId, agentId: agent.id, runId, metadata: { round } });
  try {
    const history = await loadRoomHistory(s.roomId, HISTORY_LIMIT);
    const memories = await searchMemories(agent.id, s.topic, env.MEMORY_TOP_K);
    const system = buildSystemPrompt(agent, s.office, {
      mode: "meeting",
      speakerName: memberName(s.office, s.requestedBy),
      memoryText: formatMemories(memories),
      projectContext: s.office.workspace.projectContext,
      protocol: renderProtocol("meeting", {}, s.office),
    });
    const { data, results } = await chatJson(
      getLlm(),
      {
        model: agent.model,
        temperature: agent.temperature,
        messages: [
          { role: "system", content: system },
          ...historyToMessages(history.filter((m) => m.id !== msg.id), agent, nameMaps(s.office)),
          { role: "user", content: `[Sistem rapat]: Topik: ${s.topic}\nPutaran ${round}. ${instruction}` },
        ],
      },
      MeetingTurnOutput,
    );
    const last = results[results.length - 1]!;
    await finishRun(runId, startedAt, { ok: true, usage: sumUsage(results), model: last.model });
    return { turn: data, messageId: msg.id };
  } catch (err) {
    await finishRun(runId, startedAt, { ok: false, error: (err as Error).message });
    await completeMessage(s.workspaceId, msg.id, {
      content: `_${agent.name} gagal bicara: ${(err as Error).message}_`,
      metadata: { round, error: true },
    });
    throw err;
  } finally {
    await setAgentStatus(agent, "in_meeting", `Rapat: ${s.title}`);
  }
}

async function setup(s: S): Promise<Partial<S>> {
  const [room] = await db.select().from(rooms).where(eq(rooms.id, s.roomId));
  if (!room) throw new Error("Room rapat tidak ditemukan");
  const parts = await db.select().from(roomParticipants).where(and(eq(roomParticipants.roomId, s.roomId), eq(roomParticipants.participantType, "agent")));
  const agents = await getAgentsByIds(parts.map((p) => p.agentId!).filter(Boolean));
  const moderatorId = parts.find((p) => p.isModerator)?.agentId;
  const moderator = agents.find((a) => a.id === moderatorId) ?? agents.find((a) => a.roleKey === "pm");
  if (!moderator) throw new Error("Rapat butuh agen Project Manager sebagai moderator");
  const office = await loadOfficeContext(s.workspaceId);
  const participants = agents.filter((a) => a.id !== moderator.id && a.isActive);
  for (const a of [moderator, ...participants]) await setAgentStatus(a, "in_meeting", `Rapat: ${room.title}`);
  return {
    office,
    moderator,
    participants,
    title: room.title,
    topic: room.topic ?? room.title,
    maxRounds: Math.min(room.orchestration.max_rounds ?? 3, 8),
    round: 1,
    spoken: [],
    turns: 0,
    handoffTo: null,
    nextSpeakerId: null,
    stopped: false,
  };
}

async function open(s: S): Promise<Partial<S>> {
  await publish("meeting.turn", s.workspaceId, { round: 0, speaker_agent_id: s.moderator.id, speaker_name: s.moderator.name, reason: "Membuka rapat" }, { roomId: s.roomId, agentId: s.moderator.id });
  const names = s.participants.map((p) => `${p.name} (${p.role})`).join(", ") || "-";
  const { turn, messageId } = await speak(
    s,
    s.moderator,
    `[BUKA RAPAT] Kamu moderator. Buka rapat: rumuskan tujuan, agenda singkat, dan sebut siapa yang perlu bicara. Peserta: ${names}. Jangan pakai type "decision" sekarang.`,
    0,
  );
  await completeMessage(s.workspaceId, messageId, {
    content: turn.message,
    metadata: { round: 0, turn_type: turn.type === "decision" ? "opinion" : turn.type, confidence: turn.confidence, handoff_to: turn.handoff_to },
  });
  return { handoffTo: turn.handoff_to, turns: 1 };
}

async function pickSpeaker(s: S): Promise<Partial<S>> {
  const [room] = await db.select({ status: rooms.status }).from(rooms).where(eq(rooms.id, s.roomId));
  if (room?.status !== "active") return { stopped: true, nextSpeakerId: null };
  if (s.turns >= env.MEETING_MAX_TURNS) return { nextSpeakerId: null };

  let round = s.round;
  let spoken = s.spoken;
  let candidates = s.participants.filter((p) => !spoken.includes(p.id));
  if (candidates.length === 0) {
    round += 1;
    spoken = [];
    candidates = s.participants;
    if (round > s.maxRounds || candidates.length === 0) return { round, spoken, nextSpeakerId: null };
  }

  // 1) Hormati handoff_to dari giliran sebelumnya jika valid.
  const handoff = s.handoffTo?.trim().toLowerCase();
  let chosen = handoff ? candidates.find((c) => c.name.toLowerCase() === handoff) : undefined;
  let reason = chosen ? "Diminta oleh pembicara sebelumnya" : "";

  // 2) Jika tidak ada, moderator (PM) memilih lewat LLM.
  if (!chosen) {
    const { runId, startedAt } = await startRun({ agent: s.moderator, trigger: "meeting_turn", roomId: s.roomId });
    try {
      const history = await loadRoomHistory(s.roomId, HISTORY_LIMIT);
      const system = buildSystemPrompt(s.moderator, s.office, {
        mode: "meeting",
        speakerName: memberName(s.office, s.requestedBy),
        memoryText: "Belum ada memori.",
        protocol: renderProtocol(
          "moderator",
          { meeting_topic: s.topic, round, max_rounds: s.maxRounds, candidates: candidates.map((c) => c.name).join(", ") },
          s.office,
        ),
      });
      const { data, results } = await chatJson(
        getLlm(),
        {
          model: s.moderator.model,
          temperature: 0.2,
          maxTokens: 200,
          messages: [{ role: "system", content: system }, ...historyToMessages(history, s.moderator, nameMaps(s.office)), { role: "user", content: "[Sistem rapat]: Pilih pembicara berikutnya." }],
        },
        ModeratorPick,
      );
      await finishRun(runId, startedAt, { ok: true, usage: sumUsage(results) });
      // Rapat baru boleh ditutup lebih awal setelah putaran pertama lengkap.
      if (data.should_conclude && round > 1) return { round, spoken, nextSpeakerId: null };
      chosen = candidates.find((c) => c.name.toLowerCase() === (data.next_speaker ?? "").trim().toLowerCase());
      reason = data.reason;
    } catch (err) {
      await finishRun(runId, startedAt, { ok: false, error: (err as Error).message });
      logger.warn({ err }, "Moderator gagal memilih, pakai urutan default");
    }
  }
  chosen ??= candidates[0]!;
  await publish("meeting.turn", s.workspaceId, { round, speaker_agent_id: chosen.id, speaker_name: chosen.name, reason }, { roomId: s.roomId, agentId: chosen.id });
  return { round, spoken, nextSpeakerId: chosen.id };
}

async function agentTurn(s: S): Promise<Partial<S>> {
  const agent = s.participants.find((p) => p.id === s.nextSpeakerId)!;
  const { turn, messageId } = await speak(s, agent, "Sampaikan giliranmu sesuai protokol.", s.round);
  // Hanya PM yang boleh "decision"; agen lain diturunkan jadi "opinion" dan usulan tugasnya diabaikan.
  const type = turn.type === "decision" ? "opinion" : turn.type;
  await completeMessage(s.workspaceId, messageId, {
    content: type === "pass" && !turn.message.trim() ? `_${agent.name} tidak menambahkan apa-apa._` : turn.message,
    metadata: { round: s.round, turn_type: type, confidence: turn.confidence, handoff_to: turn.handoff_to },
  });
  return { spoken: [...s.spoken, agent.id], handoffTo: turn.handoff_to, turns: s.turns + 1 };
}

async function conclude(s: S): Promise<Partial<S>> {
  if (s.stopped) {
    for (const a of [s.moderator, ...s.participants]) await setAgentStatus(a, "idle", null);
    return {};
  }
  await publish("meeting.turn", s.workspaceId, { round: s.round, speaker_agent_id: s.moderator.id, speaker_name: s.moderator.name, reason: "Menutup rapat" }, { roomId: s.roomId, agentId: s.moderator.id });
  const { turn, messageId } = await speak(
    s,
    s.moderator,
    '[TUTUP RAPAT] Tutup rapat sekarang dengan type "decision": rangkum diskusi, tulis keputusan yang direkomendasikan, dan isi proposed_tasks (boleh kosong jika tidak perlu tugas baru).',
    s.round,
  );
  const tasks = turn.proposed_tasks.length
    ? await createProposedTasks({ workspaceId: s.workspaceId, proposedByAgentId: s.moderator.id, proposals: turn.proposed_tasks, sourceRoomId: s.roomId })
    : [];
  await completeMessage(s.workspaceId, messageId, {
    content: turn.message,
    contentType: tasks.length ? "task_proposal" : "text",
    metadata: { round: s.round, turn_type: "decision", confidence: turn.confidence, proposed_task_ids: tasks.map((t) => t.id) },
  });
  await db.update(rooms).set({ status: "concluded", summary: turn.message }).where(eq(rooms.id, s.roomId));

  // Memori: setiap peserta mengingat ringkasan keputusan rapat.
  const memory = `Rapat "${s.title}" (${new Date().toISOString().slice(0, 10)}): ${turn.message}`.slice(0, 1500);
  for (const a of [s.moderator, ...s.participants]) {
    await saveMemory({ agentId: a.id, workspaceId: s.workspaceId, content: memory, memoryType: "summary", importance: 4, sourceRoomId: s.roomId });
    await setAgentStatus(a, "idle", null);
  }
  await publish("meeting.concluded", s.workspaceId, { summary: turn.message, proposed_task_ids: tasks.map((t) => t.id) }, { roomId: s.roomId });
  return {};
}

export const meetingGraph = new StateGraph(State)
  .addNode("setup", setup)
  .addNode("open", open)
  .addNode("pick_speaker", pickSpeaker)
  .addNode("agent_turn", agentTurn)
  .addNode("conclude", conclude)
  .addEdge(START, "setup")
  .addEdge("setup", "open")
  .addEdge("open", "pick_speaker")
  .addConditionalEdges("pick_speaker", (s: S) => (s.nextSpeakerId ? "agent_turn" : "conclude"), ["agent_turn", "conclude"])
  .addEdge("agent_turn", "pick_speaker")
  .addEdge("conclude", END)
  .compile();

export async function runMeeting(input: { roomId: string; workspaceId: string; requestedBy: string }): Promise<void> {
  try {
    await meetingGraph.invoke(input, { recursionLimit: 2 * env.MEETING_MAX_TURNS + 10 });
  } catch (err) {
    logger.error({ err, roomId: input.roomId }, "Rapat gagal");
    await publish("run.error", input.workspaceId, { message: `Rapat terhenti: ${(err as Error).message}`, retryable: true }, { roomId: input.roomId });
    // Kembalikan status agen peserta ke idle.
    const parts = await db.select().from(roomParticipants).where(eq(roomParticipants.roomId, input.roomId));
    for (const a of await getAgentsByIds(parts.map((p) => p.agentId).filter((x): x is string => Boolean(x)))) {
      await setAgentStatus(a, "idle", null);
    }
    throw err;
  }
}
