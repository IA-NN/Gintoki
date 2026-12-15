import * as THREE from "three";

/** Bangun ruangan kantor bergaya blok (lantai, dinding, Meeting Room kaca, dekorasi). Diadaptasi dari mockup. */

const mats = new Map<string, THREE.MeshLambertMaterial>();
export const mat = (c: string) => {
  let m = mats.get(c);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color: c });
    mats.set(c, m);
  }
  return m;
};

export function box(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  c: string | THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: { noShadow?: boolean } = {},
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof c === "string" ? mat(c) : c);
  m.position.set(x, y, z);
  m.castShadow = !opts.noShadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function buildRoom(S: THREE.Scene) {
  const ns = { noShadow: true };
  box(S, 30, 0.4, 20, "#dccbab", 0, -0.2, -1, ns);
  for (let x = -15; x < 15; x += 2) for (let z = -11; z < 9; z += 2) if (((x + z) / 2) % 2 === 0) box(S, 2, 0.02, 2, "#d1bd98", x + 1, 0.01, z + 1, ns);
  box(S, 10, 0.04, 11, "#5b7fa6", 10, 0.02, -3.5, ns);
  box(S, 30, 6, 0.4, "#f6f1e7", 0, 3, -11.2);
  box(S, 0.4, 6, 20, "#efe8da", -15.2, 3, -1);
  box(S, 30, 0.4, 0.5, "#c9b99c", 0, 0.2, -10.95);
  for (const x of [-13, 1.5]) box(S, 2.6, 2, 0.1, "#9fd3f0", x, 3.6, -10.95, ns);

  // Meeting Room kaca
  const glass = new THREE.MeshLambertMaterial({ color: 0xaee3ff, transparent: true, opacity: 0.28, depthWrite: false });
  box(S, 0.12, 3, 4.5, glass, 5, 1.5, -8.75, ns);
  box(S, 0.12, 3, 6, glass, 5, 1.5, -1, ns);
  box(S, 10, 3, 0.12, glass, 10, 1.5, 2, ns);
  box(S, 0.2, 0.2, 11, "#475569", 5, 3, -3.5);
  box(S, 10, 0.2, 0.2, "#475569", 10, 3, 2);
  for (const z of [2, -6.5, -4]) box(S, 0.2, 3, 0.2, "#475569", 5, 1.5, z);
  box(S, 5, 0.16, 2.4, "#7c5a3a", 10, 0.85, -3);
  box(S, 0.3, 0.8, 0.3, "#3f3f46", 8, 0.4, -3);
  box(S, 0.3, 0.8, 0.3, "#3f3f46", 12, 0.4, -3);
  box(S, 4, 2.2, 0.15, "#15171c", 10, 2.4, -10.9);
  box(S, 3.6, 1.8, 0.05, "#2a6df4", 10, 2.4, -10.8, ns);

  // Dekorasi
  const plant = (x: number, z: number) => {
    box(S, 0.7, 0.7, 0.7, "#b45309", x, 0.35, z);
    box(S, 0.9, 0.9, 0.9, "#22c55e", x, 1.15, z);
    box(S, 0.6, 0.6, 0.6, "#16a34a", x + 0.1, 1.8, z - 0.1);
  };
  plant(-14, -10);
  plant(4, -10);
  plant(-14, 7.5);
  plant(14, 1);
  plant(5.8, 7.5);
  box(S, 3.6, 0.7, 1.3, "#64748b", -12, 0.35, 7.6);
  box(S, 3.6, 1, 0.35, "#64748b", -12, 0.9, 8.1);
  box(S, 0.4, 0.9, 1.3, "#64748b", -13.9, 0.6, 7.6);
  box(S, 0.4, 0.9, 1.3, "#64748b", -10.1, 0.6, 7.6);
  box(S, 1.4, 1.1, 0.9, "#e5e7eb", 1, 0.55, -10.4);
  box(S, 0.8, 0.8, 0.6, "#111827", 1, 1.5, -10.5);
  box(S, 0.2, 0.25, 0.2, "#ef4444", 1.3, 1.2, -10.05);
  box(S, 4, 0.05, 3, "#f4b740", -6, 0.03, 6.2, ns);
}

/** Kursi di sekitar meja rapat. */
export function buildSeat(S: THREE.Scene, seat: [number, number]) {
  const [x, z] = seat;
  const dx = x > 13 ? 0.6 : x < 8 ? -0.6 : 0;
  const dz = dx !== 0 ? 0 : z < -3 ? -0.6 : 0.6;
  return box(S, 0.8, 0.12, 0.8, "#ef4444", x + dx, 0.55, z + dz);
}

export type Character = {
  group: THREE.Group;
  desk: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  screen: THREE.MeshBasicMaterial;
  home: { x: number; z: number };
  path: [number, number][];
  face: number;
  walking: boolean;
  /** "desk" | "meeting": tempat tujuan terakhir. */
  place: "desk" | "meeting";
};

export function buildCharacter(
  S: THREE.Scene,
  agentId: string,
  look: { pos: [number, number]; shirt: string; pants: string; skin: string; hair: string },
): Character {
  const [x, z] = look.pos;
  // Meja
  const desk = new THREE.Group();
  desk.position.set(x, 0, z);
  S.add(desk);
  box(desk, 2.4, 0.12, 1.1, "#f8fafc", 0, 1.0, 1.05);
  for (const sx of [-1.1, 1.1]) box(desk, 0.1, 1, 1, "#94a3b8", sx, 0.5, 1.05);
  const mon = box(desk, 0.95, 0.6, 0.06, "#1f2937", 0.55, 1.45, 1.35);
  mon.rotation.y = -0.35;
  box(desk, 0.12, 0.3, 0.12, "#1f2937", 0.6, 1.15, 1.38);
  const screen = new THREE.MeshBasicMaterial({ color: look.shirt });
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.5), screen);
  scr.position.set(0, 0, -0.035);
  scr.rotation.y = Math.PI;
  mon.add(scr);
  box(desk, 0.7, 0.04, 0.25, "#cbd5e1", -0.1, 1.08, 0.8);
  box(desk, 0.16, 0.22, 0.16, look.shirt, -0.85, 1.17, 1.1);
  box(desk, 0.9, 0.1, 0.9, "#334155", 0, 0.55, -0.35);
  box(desk, 0.9, 0.9, 0.12, "#334155", 0, 1.05, -0.78);

  // Karakter
  const g = new THREE.Group();
  const leg = (sx: number) => {
    const p = new THREE.Group();
    p.position.set(sx, 0.8, 0);
    box(p, 0.38, 0.8, 0.4, look.pants, 0, -0.4, 0);
    g.add(p);
    return p;
  };
  const legL = leg(-0.2);
  const legR = leg(0.2);
  box(g, 0.86, 0.85, 0.46, look.shirt, 0, 1.23, 0);
  const arm = (sx: number) => {
    const p = new THREE.Group();
    p.position.set(sx, 1.6, 0);
    box(p, 0.3, 0.8, 0.34, look.shirt, 0, -0.35, 0);
    box(p, 0.28, 0.16, 0.3, look.skin, 0, -0.8, 0);
    g.add(p);
    return p;
  };
  const armL = arm(-0.6);
  const armR = arm(0.6);
  const head = new THREE.Group();
  head.position.y = 1.95;
  g.add(head);
  box(head, 0.62, 0.62, 0.62, look.skin, 0, 0, 0);
  box(head, 0.66, 0.18, 0.66, look.hair, 0, 0.36, 0);
  box(head, 0.66, 0.4, 0.14, look.hair, 0, 0.12, -0.28);
  for (const sx of [-0.13, 0.13]) box(head, 0.09, 0.13, 0.02, "#15171c", sx, 0.04, 0.315, { noShadow: true });
  box(head, 0.24, 0.05, 0.02, "#15171c", 0, -0.13, 0.315, { noShadow: true });
  g.position.set(x, 0, z);
  S.add(g);

  for (const o of [desk, g]) o.traverse((c) => (c.userData.agentId = agentId));
  return { group: g, desk, head, armL, armR, legL, legR, screen, home: { x, z }, path: [], face: 0, walking: false, place: "desk" };
}

/** Rute jalan dari meja ke kursi rapat (lewat lorong), sama dengan mockup. */
export function pathToMeeting(c: Character, seat: [number, number]): [number, number][] {
  const { x, z } = c.group.position;
  const path: [number, number][] = [[x, z - 1.5], [3, z - 1.5], [3, -5.5], [6.5, -5.5]];
  if (seat[0] > 12) path.push([seat[0], -5.5]);
  else path.push([7, seat[1]]);
  path.push(seat);
  return path;
}

export function pathHome(c: Character): [number, number][] {
  const { x, z } = c.group.position;
  const h = c.home;
  return [x > 12 ? [x, -5.5] : [7, z], [6.5, -5.5], [3, -5.5], [3, h.z - 1.5], [h.x, h.z - 1.5], [h.x, h.z]];
}
