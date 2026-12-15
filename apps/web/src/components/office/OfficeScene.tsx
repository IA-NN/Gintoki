"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { agentLook, statusText, STATUS_CLASS } from "@/lib/agents";
import { useOffice, type CameraView } from "@/lib/store";
import type { Agent, Task } from "@/lib/types";
import { buildCharacter, buildRoom, buildSeat, pathHome, pathToMeeting, type Character } from "./buildOffice";

const VIEWS: Record<CameraView, [[number, number, number], [number, number, number]]> = {
  all: [[-1, 17, 20], [0, 0, -2]],
  work: [[-6, 11, 14], [-6, 0.5, -1]],
  meet: [[10, 11, 9], [10, 0, -3]],
  board: [[-5, 5, 2], [-5, 3.4, -9]],
};

const COLS: [Task["status"], string][] = [
  ["todo", "To Do"],
  ["in_progress", "In Progress"],
  ["review", "Review"],
  ["done", "Done"],
];

/**
 * Kantor 3D bergaya blok. Three.js dipakai langsung (tanpa react-three-fiber) supaya ringan.
 * React hanya merender label nama/status; posisi label diperbarui tiap frame lewat ref.
 */
export default function OfficeScene() {
  const stageRef = useRef<HTMLDivElement>(null);
  const tagRefs = useRef(new Map<string, HTMLButtonElement>());
  const agents = useOffice((s) => s.agents);
  const speaking = useOffice((s) => s.speaking);
  const directAgentId = useOffice((s) => s.directAgentId);
  const tab = useOffice((s) => s.tab);
  const openDirect = useOffice((s) => s.openDirect);
  const [failed, setFailed] = useState(false);
  const agentKey = agents.map((a) => a.id).join(",");

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = "block h-full w-full touch-none";
    stage.prepend(renderer.domElement);

    const S = new THREE.Scene();
    S.background = new THREE.Color("#bfe1f7");
    const cam = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
    const ctl = new OrbitControls(cam, renderer.domElement);
    ctl.enableDamping = true;
    ctl.maxPolarAngle = 1.3;
    ctl.minDistance = 8;
    ctl.maxDistance = 48;
    cam.position.set(...VIEWS.all[0]);
    ctl.target.set(...VIEWS.all[1]);

    S.add(new THREE.HemisphereLight(0xffffff, 0x8a7f70, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-8, 22, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 16, bottom: -16, near: 1, far: 60 });
    sun.shadow.bias = -0.0005;
    S.add(sun);
    buildRoom(S);

    // Papan Kanban di dinding, digambar dari data tugas.
    const bc = document.createElement("canvas");
    bc.width = 1024;
    bc.height = 512;
    const btex = new THREE.CanvasTexture(bc);
    btex.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), new THREE.MeshBasicMaterial({ map: btex }));
    board.position.set(-5.5, 3.4, -10.98);
    board.userData.board = true;
    S.add(board);
    const frameMesh = new THREE.Mesh(new THREE.BoxGeometry(8.3, 4.3, 0.1), new THREE.MeshLambertMaterial({ color: "#334155" }));
    frameMesh.position.set(-5.5, 3.4, -11.05);
    S.add(frameMesh);

    const drawBoard = () => {
      const { tasks, agents: ags } = useOffice.getState();
      const g = bc.getContext("2d")!;
      g.fillStyle = "#fbfbf8";
      g.fillRect(0, 0, 1024, 512);
      g.fillStyle = "#15171c";
      g.font = "600 34px Fredoka, Inter, sans-serif";
      g.fillText("Papan Kanban", 24, 46);
      const pending = tasks.filter((t) => t.approvalStatus === "pending").length;
      if (pending) {
        g.fillStyle = "#e8432a";
        g.font = "600 22px Inter, sans-serif";
        g.fillText(`${pending} usulan menunggu persetujuan`, 620, 44);
      }
      COLS.forEach(([status, name], i) => {
        const x = 16 + i * 252;
        g.fillStyle = "#eef0f4";
        g.fillRect(x, 66, 240, 430);
        g.fillStyle = "#15171c";
        g.font = "600 22px Inter, sans-serif";
        g.fillText(name, x + 12, 98);
        tasks
          .filter((t) => t.status === status && t.approvalStatus !== "pending" && t.approvalStatus !== "rejected")
          .sort((a, b) => a.position - b.position)
          .slice(0, 5)
          .forEach((t, j) => {
            const y = 112 + j * 76;
            const a = ags.find((ag) => ag.id === t.assigneeAgentId);
            const idx = a ? ags.indexOf(a) : 0;
            g.fillStyle = "#fff8c5";
            g.fillRect(x + 10, y, 220, 66);
            g.fillStyle = a ? agentLook(a, idx).shirt : "#94a3b8";
            g.fillRect(x + 10, y, 220, 8);
            g.fillStyle = "#15171c";
            g.font = "500 17px Inter, sans-serif";
            let text = t.title;
            while (g.measureText(text).width > 200) text = text.slice(0, -2);
            if (text !== t.title) text = text.trim() + "…";
            g.fillText(text, x + 20, y + 34);
            g.fillStyle = "#545a66";
            g.font = "15px Inter, sans-serif";
            g.fillText(a?.name ?? "Belum ada agen", x + 20, y + 56);
          });
      });
      btex.needsUpdate = true;
    };
    drawBoard();
    void document.fonts?.ready.then(drawBoard);

    // Meja & karakter agen
    const chars = new Map<string, Character>();
    const seats = new Map<string, [number, number]>();
    const pick: THREE.Object3D[] = [board];
    useOffice.getState().agents.forEach((a, i) => {
      const look = agentLook(a, i);
      const c = buildCharacter(S, a.id, look);
      chars.set(a.id, c);
      seats.set(a.id, look.seat);
      buildSeat(S, look.seat);
      pick.push(c.desk, c.group);
    });

    const roomLabels = [
      ["Meeting Room", new THREE.Vector3(10, 3.6, 2)],
      ["Area kerja", new THREE.Vector3(-6, 0.2, 7.2)],
    ] as const;
    const roomEls = roomLabels.map(([name]) => {
      const d = document.createElement("div");
      d.className = "pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-md bg-white/85 px-2.5 py-0.5 font-display text-sm font-semibold text-ink";
      d.textContent = name;
      stage.querySelector("[data-tags]")?.append(d);
      return d;
    });

    // Klik meja/karakter = Direct Chat; klik papan = tab Kanban.
    const ray = new THREE.Raycaster();
    const mv = new THREE.Vector2();
    let down: [number, number] | null = null;
    const hit = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      mv.set(((e.clientX - r.left) / r.width) * 2 - 1, (-(e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(mv, cam);
      return ray.intersectObjects(pick, true)[0]?.object.userData as { agentId?: string; board?: boolean } | undefined;
    };
    const onDown = (e: PointerEvent) => (down = [e.clientX, e.clientY]);
    const onMove = (e: PointerEvent) => {
      const h = hit(e);
      renderer.domElement.style.cursor = h?.agentId || h?.board ? "pointer" : "grab";
    };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      const h = hit(e);
      if (h?.agentId) useOffice.getState().openDirect(h.agentId);
      else if (h?.board) useOffice.getState().setTab("kanban");
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerup", onUp);

    // Tween kamera
    let tween: { t0: number; fp: THREE.Vector3; ft: THREE.Vector3; tp: THREE.Vector3; tt: THREE.Vector3 } | null = null;
    const goTo = (view: CameraView) => {
      const [p, t] = VIEWS[view];
      tween = { t0: performance.now(), fp: cam.position.clone(), ft: ctl.target.clone(), tp: new THREE.Vector3(...p), tt: new THREE.Vector3(...t) };
    };

    // Reaksi terhadap perubahan state: kamera, papan, rapat.
    let lastCam = useOffice.getState().camera.n;
    let anyInMeeting = false;
    const unsub = useOffice.subscribe((s, prev) => {
      if (s.camera.n !== lastCam) {
        lastCam = s.camera.n;
        goTo(s.camera.view);
      }
      if (s.tasks !== prev.tasks || s.agents !== prev.agents) drawBoard();
      const nowInMeeting = s.agents.some((a) => a.status === "in_meeting");
      if (nowInMeeting && !anyInMeeting) goTo("meet");
      if (!nowInMeeting && anyInMeeting) goTo("all");
      anyInMeeting = nowInMeeting;
    });

    const resize = () => {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    resize();

    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const V = new THREE.Vector3();
    let last = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = now / 1000;
      if (tween) {
        const k = Math.min(1, (now - tween.t0) / 900);
        const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        cam.position.lerpVectors(tween.fp, tween.tp, e);
        ctl.target.lerpVectors(tween.ft, tween.tt, e);
        if (k === 1) tween = null;
      }
      ctl.update();

      const st = useOffice.getState();
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      st.agents.forEach((a, i) => {
        const c = chars.get(a.id);
        if (!c) return;
        const g = c.group;
        // Tentukan tujuan: rapat atau meja.
        const want = a.status === "in_meeting" ? "meeting" : "desk";
        if (want !== c.place) {
          c.place = want;
          if (want === "meeting") {
            const seat = seats.get(a.id)!;
            c.path = pathToMeeting(c, seat);
            c.face = Math.atan2(10 - seat[0], -3 - seat[1]);
          } else {
            c.path = pathHome(c);
            c.face = 0;
          }
          c.walking = true;
        }
        const talking = st.speaking?.agentId === a.id;
        c.screen.color.set(a.status === "offline" ? "#1f2937" : agentLook(a, i).shirt);

        if (c.walking) {
          const p = c.path[0];
          if (!p) c.walking = false;
          else {
            const dx = p[0] - g.position.x;
            const dz = p[1] - g.position.z;
            const d = Math.hypot(dx, dz);
            const step = (calm ? 8 : 3.4) * dt;
            if (d <= step) {
              g.position.x = p[0];
              g.position.z = p[1];
              c.path.shift();
              if (!c.path.length) {
                c.walking = false;
                g.rotation.y = c.face;
                c.legL.rotation.x = c.legR.rotation.x = c.armL.rotation.x = c.armR.rotation.x = 0;
              }
            } else {
              g.position.x += (dx / d) * step;
              g.position.z += (dz / d) * step;
              g.rotation.y = Math.atan2(dx, dz);
              const s = Math.sin(t * 10) * 0.6;
              c.legL.rotation.x = s;
              c.legR.rotation.x = -s;
              c.armL.rotation.x = -s;
              c.armR.rotation.x = s;
            }
            g.position.y = Math.abs(Math.sin(t * 10)) * 0.06;
          }
        } else if (!calm) {
          g.position.y = 0;
          if (talking) {
            c.armL.rotation.x = -0.5 + Math.sin(t * 6) * 0.4;
            c.armR.rotation.x = -0.5 - Math.sin(t * 6) * 0.4;
            c.head.rotation.set(Math.sin(t * 8) * 0.08, 0, 0);
          } else if (a.status === "working") {
            c.armL.rotation.x = -1.1 + Math.sin(t * 14 + i) * 0.12;
            c.armR.rotation.x = -1.1 + Math.sin(t * 14 + i + 1.5) * 0.12;
            c.head.rotation.set(0.12, 0, 0);
          } else if (a.status === "thinking") {
            c.armR.rotation.x = -2.3;
            c.armL.rotation.x = 0;
            c.head.rotation.set(-0.1, 0, Math.sin(t * 2) * 0.08);
          } else if (a.status === "in_meeting") {
            c.armL.rotation.x = c.armR.rotation.x = -0.3;
            c.head.rotation.set(0, Math.sin(t * 0.8 + i) * 0.35, 0);
          } else if (a.status === "offline") {
            c.armL.rotation.x = c.armR.rotation.x = 0;
            c.head.rotation.set(0.45, 0, 0);
          } else {
            c.armL.rotation.x = c.armR.rotation.x = 0;
            c.head.rotation.set(0, Math.sin(t * 0.6 + i) * 0.3, 0);
            g.position.y = Math.sin(t * 2 + i) * 0.02;
          }
        }

        const tag = tagRefs.current.get(a.id);
        if (tag) {
          V.set(g.position.x, 2.75, g.position.z).project(cam);
          if (V.z > 1) tag.style.display = "none";
          else {
            tag.style.display = "";
            tag.style.transform = `translate(${(V.x * 0.5 + 0.5) * w}px,${(-V.y * 0.5 + 0.5) * h}px) translate(-50%,-100%)`;
          }
        }
      });
      roomLabels.forEach(([, v], i) => {
        const el = roomEls[i]!;
        V.copy(v).project(cam);
        el.style.display = V.z > 1 ? "none" : "";
        el.style.left = `${(V.x * 0.5 + 0.5) * w}px`;
        el.style.top = `${(-V.y * 0.5 + 0.5) * h}px`;
      });
      renderer.render(S, cam);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      unsub();
      ro.disconnect();
      ctl.dispose();
      roomEls.forEach((el) => el.remove());
      renderer.domElement.remove();
      S.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      btex.dispose();
      renderer.dispose();
    };
    // Scene dibangun ulang hanya jika daftar agen berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentKey]);

  const meetingOn = agents.some((a) => a.status === "in_meeting");

  return (
    <section ref={stageRef} className="relative h-full min-h-[420px] overflow-hidden bg-scene" aria-label="Kantor virtual 3D">
      {failed && <div className="absolute inset-0 grid place-items-center p-6 text-center font-display text-lg">Browser ini tidak mendukung WebGL. Panel di samping tetap bisa dipakai.</div>}
      <div data-tags className="pointer-events-none absolute inset-0">
        {agents.map((a, i) => (
          <AgentTag
            key={a.id}
            agent={a}
            index={i}
            selected={tab === "chat" && directAgentId === a.id}
            talking={speaking?.agentId === a.id}
            onClick={() => openDirect(a.id)}
            ref={(el) => {
              if (el) tagRefs.current.set(a.id, el);
              else tagRefs.current.delete(a.id);
            }}
          />
        ))}
      </div>
      <p className="absolute left-3 top-3 hidden max-w-[calc(100%-24px)] rounded-lg bg-white/90 px-2.5 py-1.5 text-[13px] text-ink sm:block">
        Seret untuk memutar, scroll untuk zoom. Klik meja atau nama agen untuk Direct Chat.
      </p>
      <Hud meetingOn={meetingOn} />
    </section>
  );
}

function AgentTag({ agent, index, selected, talking, onClick, ref }: { agent: Agent; index: number; selected: boolean; talking: boolean; onClick: () => void; ref: (el: HTMLButtonElement | null) => void }) {
  const look = agentLook(agent, index);
  return (
    <button
      ref={ref}
      onClick={onClick}
      aria-label={`Buka Direct Chat dengan ${agent.name}, ${agent.role}. Status: ${statusText(agent)}`}
      className="pointer-events-auto absolute left-0 top-0 flex flex-col items-center gap-0.5 whitespace-nowrap"
      style={{ transform: "translate(-9999px,-9999px)" }}
    >
      <b
        className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-display text-[13px] font-semibold shadow-[0_2px_0_rgba(0,0,0,.18)] ${selected ? "bg-ink text-white" : "bg-white text-ink"} ${talking ? "outline-3 outline-accent" : ""}`}
      >
        <span className="h-2 w-2 flex-none rounded-full" style={{ background: look.shirt }} />
        {agent.name} · {look.short}
      </b>
      <i className={`max-w-[200px] truncate rounded-full px-2 py-0.5 text-xs font-medium not-italic text-white ${talking ? "bg-accent" : STATUS_CLASS[agent.status]}`}>
        {talking ? "Bicara…" : statusText(agent)}
      </i>
    </button>
  );
}

function Hud({ meetingOn }: { meetingOn: boolean }) {
  const moveCamera = useOffice((s) => s.moveCamera);
  const openMeeting = useOffice((s) => s.openMeeting);
  const rooms = useOffice((s) => s.rooms);
  const activeMeeting = rooms.find((r) => r.type === "meeting" && r.status === "active");
  const views: [CameraView, string][] = [
    ["all", "Seluruh kantor"],
    ["work", "Area kerja"],
    ["meet", "Meeting Room"],
    ["board", "Papan Kanban"],
  ];
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-end gap-2">
      <div className="pointer-events-auto flex max-w-full gap-1 overflow-x-auto rounded-xl bg-white/92 p-1 shadow-[0_2px_0_rgba(0,0,0,.12)]" role="group" aria-label="Sudut kamera">
        {views.map(([v, label]) => (
          <button key={v} onClick={() => moveCamera(v)} className="h-10 flex-none rounded-lg px-3 text-sm font-medium text-ink hover:bg-slate-100">
            {label}
          </button>
        ))}
      </div>
      <button
        onClick={() => openMeeting(activeMeeting?.id ?? null)}
        className="btn-chunky pointer-events-auto ms-auto h-12 rounded-xl bg-accent px-4 font-display text-base font-semibold text-white"
      >
        {meetingOn && activeMeeting ? "Lihat rapat berjalan" : "Mulai rapat"}
      </button>
    </div>
  );
}
