'use client';

// Oficina in 3D (isometric, low poly). Everything is built from simple shapes here: no model files to download.
// The team sits at the desks, the AI robots work by the windows and customers waiting for a person sit in the lounge.
import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { WaitLevel } from '@/lib/office';

export interface ScenePerson {
  key: string;
  name: string;
  online: boolean;
  typing: boolean;
  onChat: string | null;
  assigned: number;
  available: boolean;
  color: string;
}
export interface SceneRobot {
  key: string;
  label: string; // customer it's answering
}
export interface SceneCustomer {
  key: string;
  name: string;
  wait: string; // "12 min"
  isNew: boolean; // just handed over: walks from the AI zone to the lounge
  level: WaitLevel; // label color: green, amber, red (stale ones don't sit in the lounge)
}

const C = {
  // Pixel office: navy carpet, grey cubicles, wooden desks, blue chairs.
  floorA: '#3c4466',
  floorB: '#384062',
  wall: '#d9d3c5',
  wallTop: '#f1ede4',
  orange: '#a8653a', // wood (legs, door, pots)
  deskTop: '#b5703f',
  deskSide: '#8c522c',
  panel: '#c8c5bb',
  panelTrim: '#9b988f',
  chair: '#2e4c84',
  sofa: '#3f6e8c',
  white: '#f8fafc',
  dark: '#1f2937',
  screenOn: '#7dd3fc',
  screenOff: '#334155',
  glass: '#9fd3e6',
  frame: '#1e2a4a',
  green: '#7ac74f',
  skin: ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'],
  hair: ['#2d1b0e', '#4a2c17', '#111827', '#7c4a1e', '#b45309'],
};

// Light by the hour in Colombia: day, sunset, night (the lamps and screens light the office).
type Mood = { bg: string; ambient: number; sun: number; sunColor: string; glass: string; night: boolean };
const MOODS: Record<'day' | 'evening' | 'night', Mood> = {
  day: { bg: '#cbd5e1', ambient: 0.9, sun: 1.5, sunColor: '#ffffff', glass: '#9fd3e6', night: false },
  evening: { bg: '#e8b896', ambient: 0.75, sun: 1.25, sunColor: '#ffcf99', glass: '#f7a965', night: false },
  night: { bg: '#111827', ambient: 0.42, sun: 0.45, sunColor: '#a5b4fc', glass: '#1e3a8a', night: true },
};

const first = (name: string) => {
  const w = name.trim().split(/\s+/)[0] || name;
  return w.length > 12 ? `${w.slice(0, 11)}…` : w;
};

const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

// ---------- basic pieces ----------

function Box({ p, s, c, r, cast = true, receive = false, emissive }: { p: [number, number, number]; s: [number, number, number]; c: string; r?: [number, number, number]; cast?: boolean; receive?: boolean; emissive?: string }) {
  return (
    <mesh position={p} rotation={r} castShadow={cast} receiveShadow={receive}>
      <boxGeometry args={s} />
      <meshStandardMaterial color={c} emissive={emissive || '#000000'} emissiveIntensity={emissive ? 0.6 : 0} roughness={0.85} />
    </mesh>
  );
}

type Tone = 'light' | 'amber' | 'violet' | 'gray' | 'green' | 'red';
// Labels look like a green terminal: a name line and a status line ("ESCRIBIENDO (OMAR)"), with a little tail.
const TONE: Record<Tone, { box: string; sub: string }> = {
  light: { box: 'border-emerald-500 text-emerald-300', sub: 'text-emerald-400/90' },
  green: { box: 'border-emerald-500 text-emerald-300', sub: 'text-emerald-400/90' },
  violet: { box: 'border-cyan-400 text-cyan-200', sub: 'text-cyan-300/90' },
  amber: { box: 'border-amber-400 text-amber-200', sub: 'text-amber-300/90' },
  red: { box: 'border-red-500 text-red-200 animate-pulse', sub: 'text-red-300' },
  gray: { box: 'border-slate-500 text-slate-300', sub: 'text-slate-400' },
};
function Label({ y, children, sub, tone = 'light', onClick, title }: { y: number; children: React.ReactNode; sub?: React.ReactNode; tone?: Tone; onClick?: () => void; title?: string }) {
  const t = TONE[tone];
  return (
    <Html position={[0, y, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: onClick ? 'auto' : 'none' }}>
      <div onClick={onClick} title={title} className={`relative whitespace-nowrap rounded-[3px] border-2 bg-[#0b1410]/95 px-1.5 py-[1px] font-mono text-[10px] leading-[14px] uppercase tracking-wide text-center shadow-[0_2px_0_rgba(0,0,0,0.35)] select-none ${t.box} ${onClick ? 'cursor-pointer hover:brightness-125' : ''}`}>
        <div className="font-bold">{children}</div>
        {sub && <div className={`text-[9px] leading-[12px] ${t.sub}`}>{sub}</div>}
        <span className={`absolute left-1/2 -bottom-[5px] -translate-x-1/2 w-2 h-2 rotate-45 border-b-2 border-r-2 bg-[#0b1410] ${t.box.split(' ')[0]}`} />
      </div>
    </Html>
  );
}

// ---------- room ----------

function Room({ mood }: { mood: Mood }) {
  const planks = useMemo(() => Array.from({ length: 18 }, (_, i) => i), []);
  return (
    <group>
      {/* wooden floor */}
      {planks.map((i) => (
        <Box key={i} p={[-9 + 0.5 + i, -0.05, 0]} s={[0.98, 0.1, 13]} c={i % 2 ? C.floorA : C.floorB} cast={false} receive />
      ))}
      <Box p={[0, -0.25, 0]} s={[18.4, 0.3, 13.4]} c="#f3e3c8" cast={false} />
      {/* walls: back and left */}
      <Box p={[0, 2, -6.65]} s={[18.3, 4, 0.3]} c={C.wall} receive />
      <Box p={[-9.15, 2, 0]} s={[0.3, 4, 13.6]} c={C.wall} receive />
      <Box p={[0, 4.03, -6.65]} s={[18.3, 0.06, 0.3]} c={C.wallTop} cast={false} />
      <Box p={[-9.15, 4.03, 0]} s={[0.3, 0.06, 13.6]} c={C.wallTop} cast={false} />
      {/* windows over the AI zone */}
      {[2.4, 6.4].map((x) => (
        <group key={x} position={[x, 2.2, -6.48]}>
          <Box p={[0, 0, 0]} s={[2.4, 2.2, 0.06]} c={C.frame} cast={false} />
          <Box p={[-0.58, 0, 0.03]} s={[1.05, 2.0, 0.04]} c={mood.glass} cast={false} emissive={mood.night ? '#1e40af' : undefined} />
          <Box p={[0.58, 0, 0.03]} s={[1.05, 2.0, 0.04]} c={mood.glass} cast={false} emissive={mood.night ? '#1e40af' : undefined} />
        </group>
      ))}
      {/* door on the left wall */}
      <group position={[-8.98, 1.15, -3.6]}>
        <Box p={[0, 0, 0]} s={[0.06, 2.3, 1.2]} c={C.orange} cast={false} />
        <Box p={[0.05, 0.3, 0]} s={[0.04, 0.8, 0.9]} c="#f59e5b" cast={false} />
        <Box p={[0.08, 0, 0.42]} s={[0.06, 0.06, 0.12]} c={C.dark} cast={false} />
      </group>
      {/* whiteboard with a chart, clock, AC units */}
      <group position={[-8.98, 2.2, 0.6]}>
        <Box p={[0, 0, 0]} s={[0.05, 1.3, 2.6]} c={C.white} cast={false} />
        <Box p={[0.03, -0.3, -0.7]} s={[0.02, 0.4, 0.2]} c="#22c55e" cast={false} />
        <Box p={[0.03, -0.2, -0.3]} s={[0.02, 0.6, 0.2]} c={C.orange} cast={false} />
        <Box p={[0.03, -0.05, 0.1]} s={[0.02, 0.9, 0.2]} c="#3b82f6" cast={false} />
      </group>
      <mesh position={[-2.2, 3.1, -6.48]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.32, 0.32, 0.06, 8]} />
        <meshStandardMaterial color={C.white} />
      </mesh>
      <Box p={[-2.2, 3.15, -6.44]} s={[0.04, 0.2, 0.02]} c={C.dark} cast={false} />
      <Box p={[-2.14, 3.1, -6.44]} s={[0.14, 0.04, 0.02]} c={C.dark} cast={false} />
      <Box p={[-5.5, 3.5, -6.4]} s={[1.6, 0.4, 0.3]} c={C.white} cast={false} />
      <Box p={[-8.85, 3.5, 4.2]} s={[0.3, 0.4, 1.6]} c={C.white} cast={false} />
      {/* bookshelves and plants */}
      <Shelf p={[-7.2, 0, -6.1]} />
      <Shelf p={[-5.6, 0, -6.1]} />
      <Plant p={[-8.4, 0, -5.9]} />
      <Plant p={[-0.6, 0, -5.9]} />
      <Plant p={[8.4, 0, 5.8]} />
      <WaterCooler p={[-1.6, 0, -6.1]} />
    </group>
  );
}

function Shelf({ p }: { p: [number, number, number] }) {
  const books = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#14b8a6'];
  return (
    <group position={p}>
      <Box p={[0, 0.9, -0.12]} s={[1.4, 1.8, 0.22]} c={C.white} />
      <Box p={[-0.68, 0.9, 0.05]} s={[0.05, 1.8, 0.45]} c={C.white} />
      <Box p={[0.68, 0.9, 0.05]} s={[0.05, 1.8, 0.45]} c={C.white} />
      <Box p={[0, 1.78, 0.05]} s={[1.4, 0.05, 0.45]} c={C.white} />
      {[0.35, 0.95, 1.5].map((y, row) => (
        <group key={y}>
          <Box p={[0, y - 0.18, 0.05]} s={[1.3, 0.04, 0.42]} c="#e2e8f0" cast={false} />
          {[0, 1, 2, 3, 4].map((i) => (
            <Box key={i} p={[-0.48 + i * 0.22, y + 0.02, 0.1]} s={[0.14, 0.36, 0.3]} c={books[(i + row * 2) % books.length]} cast={false} />
          ))}
        </group>
      ))}
    </group>
  );
}

function Plant({ p }: { p: [number, number, number] }) {
  return (
    <group position={p}>
      <mesh position={[0, 0.3, 0]} castShadow>
        <cylinderGeometry args={[0.28, 0.22, 0.6, 6]} />
        <meshStandardMaterial color={C.orange} flatShading />
      </mesh>
      <mesh position={[0, 1.05, 0]} castShadow>
        <icosahedronGeometry args={[0.5, 0]} />
        <meshStandardMaterial color={C.green} flatShading />
      </mesh>
    </group>
  );
}

function WaterCooler({ p }: { p: [number, number, number] }) {
  return (
    <group position={p}>
      <Box p={[0, 0.5, 0]} s={[0.45, 1, 0.45]} c={C.white} />
      <mesh position={[0, 1.25, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.2, 0.5, 8]} />
        <meshStandardMaterial color="#60a5fa" transparent opacity={0.85} flatShading />
      </mesh>
    </group>
  );
}

// ---------- furniture ----------

function Chair({ p, rot }: { p: [number, number, number]; rot: number }) {
  return (
    <group position={p} rotation={[0, rot, 0]}>
      <Box p={[0, 0.45, 0]} s={[0.5, 0.08, 0.5]} c={C.chair} />
      <Box p={[0, 0.8, -0.24]} s={[0.5, 0.6, 0.08]} c={C.chair} />
      <Box p={[0, 0.22, 0]} s={[0.06, 0.44, 0.06]} c={C.dark} />
      <Box p={[0, 0.03, 0]} s={[0.5, 0.04, 0.08]} c={C.dark} cast={false} />
      <Box p={[0, 0.03, 0]} s={[0.08, 0.04, 0.5]} c={C.dark} cast={false} />
    </group>
  );
}

function Monitor({ p, rot, on, busy }: { p: [number, number, number]; rot: number; on: boolean; busy: boolean }) {
  const screen = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (!screen.current) return;
    screen.current.emissiveIntensity = on ? (busy ? 0.55 + Math.sin(clock.elapsedTime * 6) * 0.15 : 0.45) : 0;
  });
  return (
    <group position={p} rotation={[0, rot, 0]}>
      <Box p={[0, 0.3, 0]} s={[0.62, 0.42, 0.05]} c={C.dark} />
      <mesh position={[0, 0.3, 0.03]}>
        <boxGeometry args={[0.56, 0.36, 0.01]} />
        <meshStandardMaterial ref={screen} color={on ? C.screenOn : C.screenOff} emissive={C.screenOn} emissiveIntensity={0} />
      </mesh>
      <Box p={[0, 0.06, 0]} s={[0.06, 0.12, 0.05]} c={C.dark} />
      <Box p={[0, 0.01, 0.05]} s={[0.25, 0.02, 0.15]} c={C.dark} cast={false} />
      <Box p={[0, 0.01, 0.3]} s={[0.42, 0.02, 0.14]} c="#cbd5e1" cast={false} />
    </group>
  );
}

// A pod: four cubicles (wooden desk, drawers, grey panels with notes pinned on them).
function Pod({ p }: { p: [number, number, number] }) {
  return (
    <group position={p}>
      <Box p={[0, 0.78, 0]} s={[2.6, 0.06, 1.5]} c={C.deskTop} receive />
      {[-1.15, 1.15].map((x) =>
        [-0.45, 0.45].map((z) => <Box key={`${x}${z}`} p={[x, 0.38, z]} s={[0.28, 0.74, 0.55]} c={C.deskSide} />),
      )}
      {/* panels: middle, between seats, ends */}
      <Box p={[0, 0.85, 0]} s={[2.7, 1.7, 0.08]} c={C.panel} />
      <Box p={[0, 1.71, 0]} s={[2.72, 0.04, 0.12]} c={C.panelTrim} cast={false} />
      <Box p={[0, 0.7, -0.4]} s={[0.07, 1.4, 0.8]} c={C.panel} />
      <Box p={[0, 0.7, 0.4]} s={[0.07, 1.4, 0.8]} c={C.panel} />
      {[-1.33, 1.33].map((x) => (
        <Box key={x} p={[x, 0.7, 0]} s={[0.07, 1.4, 1.7]} c={C.panel} />
      ))}
      {[
        [-0.7, 1.25, -0.05, '#f8fafc'],
        [-0.35, 1.35, -0.05, '#fde68a'],
        [0.6, 1.3, 0.05, '#f8fafc'],
        [0.95, 1.2, 0.05, '#bbf7d0'],
      ].map(([x, y, z, c], i) => (
        <Box key={i} p={[x as number, y as number, z as number]} s={[0.2, 0.26, 0.02]} c={c as string} cast={false} />
      ))}
    </group>
  );
}

function Sofa({ p, rot, seats }: { p: [number, number, number]; rot: number; seats: number }) {
  const w = seats * 0.9 + 0.3;
  return (
    <group position={p} rotation={[0, rot, 0]}>
      <Box p={[0, 0.25, 0]} s={[w, 0.5, 0.9]} c={C.sofa} />
      <Box p={[0, 0.7, -0.35]} s={[w, 0.6, 0.2]} c="#355e78" />
      <Box p={[-w / 2 + 0.1, 0.55, 0]} s={[0.2, 0.3, 0.9]} c="#355e78" />
      <Box p={[w / 2 - 0.1, 0.55, 0]} s={[0.2, 0.3, 0.9]} c="#355e78" />
    </group>
  );
}

// ---------- characters ----------

function Person({ shirt, seed, typing, sitting = true, walking = false }: { shirt: string; seed: number; typing?: boolean; sitting?: boolean; walking?: boolean }) {
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const skin = C.skin[seed % C.skin.length];
  const hair = C.hair[(seed >> 3) % C.hair.length];
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + (seed % 100);
    if (armL.current && armR.current) {
      if (typing) {
        armL.current.rotation.x = -1.25 + Math.sin(t * 18) * 0.12;
        armR.current.rotation.x = -1.25 + Math.sin(t * 18 + Math.PI) * 0.12;
      } else if (walking) {
        armL.current.rotation.x = Math.sin(t * 8) * 0.5;
        armR.current.rotation.x = -Math.sin(t * 8) * 0.5;
      } else {
        armL.current.rotation.x = sitting ? -1.1 : 0;
        armR.current.rotation.x = sitting ? -1.1 : 0;
      }
    }
    if (walking && legL.current && legR.current) {
      legL.current.rotation.x = Math.sin(t * 8) * 0.55;
      legR.current.rotation.x = -Math.sin(t * 8) * 0.55;
    }
    if (body.current) body.current.position.y = walking ? Math.abs(Math.sin(t * 8)) * 0.05 : Math.sin(t * 1.5) * 0.01;
  });
  const hip = sitting ? 0.52 : 0.82;
  return (
    <group ref={body}>
      {/* legs */}
      {sitting ? (
        <>
          {[-0.1, 0.1].map((x) => (
            <group key={x}>
              <Box p={[x, hip, 0.2]} s={[0.15, 0.14, 0.42]} c="#1e3a5f" />
              <Box p={[x, 0.25, 0.4]} s={[0.14, 0.5, 0.14]} c="#1e3a5f" />
            </group>
          ))}
        </>
      ) : (
        [-0.1, 0.1].map((x, i) => (
          <group key={x} ref={i ? legR : legL} position={[x, hip, 0]}>
            <Box p={[0, -0.41, 0]} s={[0.15, 0.82, 0.15]} c="#1e3a5f" />
          </group>
        ))
      )}
      {/* torso, head, hair */}
      <mesh position={[0, hip + 0.33, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.24, 0.62, 6]} />
        <meshStandardMaterial color={shirt} flatShading />
      </mesh>
      <mesh position={[0, hip + 0.86, 0]} castShadow>
        <icosahedronGeometry args={[0.21, 0]} />
        <meshStandardMaterial color={skin} flatShading />
      </mesh>
      <mesh position={[0, hip + 0.96, -0.03]} castShadow>
        <icosahedronGeometry args={[0.19, 0]} />
        <meshStandardMaterial color={hair} flatShading />
      </mesh>
      {/* arms (pivot at the shoulder) */}
      {[-0.27, 0.27].map((x, i) => (
        <group key={x} ref={i ? armR : armL} position={[x, hip + 0.58, 0]}>
          <Box p={[0, -0.24, 0]} s={[0.1, 0.48, 0.1]} c={shirt} />
          <Box p={[0, -0.5, 0]} s={[0.09, 0.08, 0.09]} c={skin} cast={false} />
        </group>
      ))}
    </group>
  );
}

function Robot({ busy, seed, asleep = false }: { busy: boolean; seed: number; asleep?: boolean }) {
  const head = useRef<THREE.Group>(null);
  const antenna = useRef<THREE.MeshStandardMaterial>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + seed;
    if (head.current) {
      head.current.rotation.y = asleep ? 0 : busy ? Math.sin(t * 1.3) * 0.15 : Math.sin(t * 0.6) * 0.35;
      head.current.rotation.x = asleep ? 0.35 + Math.sin(t * 1.2) * 0.04 : 0;
    }
    if (antenna.current) antenna.current.emissiveIntensity = asleep ? 0 : 0.4 + Math.max(0, Math.sin(t * 4)) * 1.2;
    if (armL.current && armR.current) {
      armL.current.rotation.x = busy ? -1.3 + Math.sin(t * 20) * 0.12 : -1.0;
      armR.current.rotation.x = busy ? -1.3 + Math.sin(t * 20 + Math.PI) * 0.12 : -1.0;
    }
  });
  return (
    <group>
      <Box p={[0, 0.25, 0.1]} s={[0.3, 0.5, 0.3]} c="#94a3b8" />
      <Box p={[0, 0.82, 0]} s={[0.48, 0.55, 0.36]} c="#e2e8f0" />
      <Box p={[0, 0.85, 0.19]} s={[0.24, 0.18, 0.02]} c="#6366f1" emissive="#6366f1" cast={false} />
      <group ref={head} position={[0, 1.28, 0]}>
        <Box p={[0, 0, 0]} s={[0.42, 0.32, 0.36]} c={C.white} />
        <Box p={[-0.09, 0.02, 0.185]} s={[0.08, asleep ? 0.015 : 0.06, 0.02]} c={asleep ? '#475569' : '#22d3ee'} emissive={asleep ? undefined : '#22d3ee'} cast={false} />
        <Box p={[0.09, 0.02, 0.185]} s={[0.08, asleep ? 0.015 : 0.06, 0.02]} c={asleep ? '#475569' : '#22d3ee'} emissive={asleep ? undefined : '#22d3ee'} cast={false} />
        <Box p={[0, 0.24, 0]} s={[0.03, 0.16, 0.03]} c="#94a3b8" cast={false} />
        <mesh position={[0, 0.34, 0]}>
          <icosahedronGeometry args={[0.05, 0]} />
          <meshStandardMaterial ref={antenna} color="#f43f5e" emissive="#f43f5e" emissiveIntensity={0.6} />
        </mesh>
      </group>
      {[-0.31, 0.31].map((x, i) => (
        <group key={x} ref={i ? armR : armL} position={[x, 1.0, 0]}>
          <Box p={[0, -0.22, 0]} s={[0.1, 0.44, 0.1]} c="#cbd5e1" />
        </group>
      ))}
    </group>
  );
}

// ---------- layout ----------

// Team seats: 4 pods of 4 (16 desks), filled in order.
const PODS: [number, number][] = [
  [0.6, 0.2],
  [4.6, 0.2],
  [0.6, 4.1],
  [4.6, 4.1],
];
const SEATS = PODS.flatMap(([px, pz]) => [
  { x: px - 0.62, z: pz - 1.15, rot: 0 },
  { x: px + 0.62, z: pz - 1.15, rot: 0 },
  { x: px - 0.62, z: pz + 1.15, rot: Math.PI },
  { x: px + 0.62, z: pz + 1.15, rot: Math.PI },
]);
export const MAX_DESKS = SEATS.length;

// Robots along the windows.
const ROBOT_X = [1.4, 2.7, 4.0, 5.3, 6.6, 7.9];
export const MAX_ROBOTS = ROBOT_X.length;

// Lounge seats (two sofas of three).
const LOUNGE = [
  { x: -8.0, z: 1.4, rot: Math.PI / 2 },
  { x: -8.0, z: 2.3, rot: Math.PI / 2 },
  { x: -8.0, z: 3.2, rot: Math.PI / 2 },
  { x: -6.3, z: 5.6, rot: Math.PI },
  { x: -5.4, z: 5.6, rot: Math.PI },
  { x: -4.5, z: 5.6, rot: Math.PI },
];
export const MAX_LOUNGE = LOUNGE.length;
const WALK_FROM = new THREE.Vector3(4.6, 0, -3.2);
const WALK_MS = 4500;

function Customer({ c, seat, lift, onOpen }: { c: SceneCustomer; seat: (typeof LOUNGE)[number]; lift: number; onOpen: () => void }) {
  const g = useRef<THREE.Group>(null);
  const start = useRef<number | null>(c.isNew ? null : -1);
  const [walking, setWalking] = React.useState(c.isNew);
  const target = useMemo(() => new THREE.Vector3(seat.x + Math.sin(seat.rot) * 0.15, 0, seat.z + Math.cos(seat.rot) * 0.15), [seat]);
  useFrame(({ clock }) => {
    if (!g.current) return;
    if (start.current === -1) {
      g.current.position.copy(target);
      g.current.rotation.y = seat.rot;
      return;
    }
    if (start.current === null) start.current = clock.elapsedTime * 1000;
    const k = Math.min(1, (clock.elapsedTime * 1000 - start.current) / WALK_MS);
    g.current.position.lerpVectors(WALK_FROM, target, k);
    g.current.rotation.y = k < 1 ? Math.atan2(target.x - WALK_FROM.x, target.z - WALK_FROM.z) : seat.rot;
    if (k >= 1) {
      start.current = -1;
      setWalking(false);
    }
  });
  const seed = hash(c.key);
  const shirts = ['#38bdf8', '#a78bfa', '#f472b6', '#34d399', '#fbbf24', '#60a5fa'];
  return (
    <group ref={g} position={c.isNew ? WALK_FROM : target} onClick={(e) => (e.stopPropagation(), onOpen())}>
      <Person shirt={shirts[seed % shirts.length]} seed={seed} sitting={!walking} walking={walking} />
      <Label y={walking ? 2.15 : 1.9 + lift} tone={c.level === 'ok' ? 'green' : c.level === 'warn' ? 'amber' : 'red'} onClick={onOpen} title={`Atender a ${c.name}`} sub={walking ? 'Pasa a la sala' : `Espera ${c.wait}`}>
        {first(c.name)}
      </Label>
    </group>
  );
}

function CameraRig() {
  const { camera, size } = useThree();
  useLayoutEffect(() => {
    const cam = camera as THREE.OrthographicCamera;
    cam.zoom = Math.max(16, Math.min(size.width / (size.width < 640 ? 18.5 : 21), size.height / 14.5));
    cam.position.set(20, 18, 20);
    cam.lookAt(0, 0, 0);
    cam.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  return null;
}

function Scene({ people, robots, aiOn, aiTotal, customers, extraWaiting, onOpenCustomer, onOpenPerson, onOpenAi, mood: moodName }: OfficeSceneProps) {
  const mood = MOODS[moodName];
  // Only connected people sit at a desk (the list beside the office shows who is off).
  const seated = people.filter((p) => p.online).slice(0, MAX_DESKS);
  const robotList = aiOn ? (robots.length ? robots.slice(0, MAX_ROBOTS) : [{ key: 'idle', label: '' }]) : [{ key: 'sleep', label: '' }, { key: 'sleep2', label: '' }];
  const lounge = customers.slice(0, MAX_LOUNGE);
  const more = customers.length - lounge.length + extraWaiting;
  return (
    <>
      <CameraRig />
      <color attach="background" args={[mood.bg]} />
      <ambientLight intensity={mood.ambient} />
      <hemisphereLight args={['#fff7ed', '#c89a70', mood.night ? 0.3 : 0.6]} />
      <directionalLight position={[10, 18, 14]} intensity={mood.sun} color={mood.sunColor} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={14} shadow-camera-bottom={-14} shadow-bias={-0.0005} />
      {mood.night && (
        <>
          <pointLight position={[2.6, 3.6, 2.2]} intensity={18} distance={12} color="#ffe2b0" />
          <pointLight position={[-6, 3.6, 3.4]} intensity={10} distance={9} color="#ffd29a" />
          <pointLight position={[4.6, 3.4, -4.6]} intensity={8} distance={8} color="#c7d2fe" />
        </>
      )}
      <Room mood={mood} />

      {/* team */}
      {PODS.map(([x, z]) => (
        <Pod key={`${x}${z}`} p={[x, 0, z]} />
      ))}
      {SEATS.map((s, i) => {
        const person = seated[i];
        const monitorZ = s.rot === 0 ? s.z + 0.62 : s.z - 0.62;
        const busy = Boolean(person && (person.typing || person.onChat));
        return (
          <group key={i}>
            <Chair p={[s.x, 0, s.z - (s.rot === 0 ? 0.05 : -0.05)]} rot={s.rot} />
            <Monitor p={[s.x, 0.81, monitorZ]} rot={s.rot === 0 ? Math.PI : 0} on={Boolean(person)} busy={Boolean(person?.typing)} />
            {person && (
              <group position={[s.x, 0, s.z]} rotation={[0, s.rot, 0]} onClick={(e) => (e.stopPropagation(), onOpenPerson(person.key))}>
                <Person shirt={person.color} seed={hash(person.key)} typing={busy} />
                <Label
                  y={2.2 + ((i + 1) % 2) * 0.62}
                  tone={person.available ? 'green' : 'amber'}
                  onClick={() => onOpenPerson(person.key)}
                  title={person.onChat ? `${person.name} · con ${person.onChat}` : person.name}
                  sub={
                    <>
                      {person.typing ? 'Escribiendo' : person.onChat ? 'En chat' : person.available ? 'Disponible' : 'No recibe chats'}
                      {person.onChat ? ` (${first(person.onChat)})` : ''}
                      {person.typing && <span className="animate-pulse">▌</span>}
                    </>
                  }
                >
                  {first(person.name)}
                </Label>
              </group>
            )}
          </group>
        );
      })}
      {!seated.length && (
        <group position={[2.6, 0, 2.15]}>
          <Label y={1.6} tone="gray" sub="Sin turnos activos">
            Equipo desconectado
          </Label>
        </group>
      )}

      {/* AI zone by the windows */}
      <Box p={[4.65, 0.78, -5.75]} s={[8.2, 0.06, 1.0]} c={C.deskTop} receive />
      {[0.7, 8.6].map((x) => (
        <Box key={x} p={[x, 0.38, -5.75]} s={[0.06, 0.76, 0.9]} c={C.orange} />
      ))}
      <group position={[4.65, 0, -3.7]}>
        <Label y={0.35} tone={aiOn ? 'violet' : 'gray'} onClick={onOpenAi} title={aiOn ? 'Ver el asistente' : 'Encender el asistente'} sub={aiOn ? `${aiTotal} ${aiTotal === 1 ? 'conversación' : 'conversaciones'}` : 'Apagada · toca para encender'}>
          Zona IA
        </Label>
      </group>
      {ROBOT_X.map((x, i) => {
        // Every other desk first, so the labels of neighbours don't cover each other.
        const r = robotList[[0, 3, 1, 4, 2, 5][i]];
        const asleep = Boolean(r && r.key.startsWith('sleep'));
        return (
          <group key={x}>
            <Chair p={[x, 0, -4.95]} rot={Math.PI} />
            <Monitor p={[x, 0.81, -5.95]} rot={0} on={Boolean(r) && !asleep} busy={Boolean(r && r.key !== 'idle' && !asleep)} />
            {r && (
              <group position={[x, 0.05, -4.85]} rotation={[0, Math.PI, 0]}>
                <Robot busy={r.key !== 'idle' && !asleep} asleep={asleep} seed={i * 1.7} />
                {asleep && (
                  <Label y={1.85} tone="gray">
                    Zzz
                  </Label>
                )}
                {r.label && (
                  <Label y={2.0 + (i % 2) * 0.62} tone="violet" sub={`Respondiendo (${first(r.label)})`}>
                    IA
                  </Label>
                )}
              </group>
            )}
          </group>
        );
      })}

      {/* lounge: customers waiting for a person */}
      <Sofa p={[-8.15, 0, 2.3]} rot={Math.PI / 2} seats={3} />
      <Sofa p={[-5.4, 0, 5.75]} rot={Math.PI} seats={3} />
      <Box p={[-6.4, 0.22, 3.4]} s={[1.2, 0.06, 0.8]} c={C.white} />
      <Box p={[-6.4, 0.1, 3.4]} s={[0.9, 0.2, 0.5]} c={C.orange} />
      <Box p={[-5.9, 0.01, 3.2]} s={[4.4, 0.02, 3.6]} c="#f4d4b5" cast={false} receive />
      <group position={[-6.4, 0, 3.4]}>
        <Label y={0.9} tone={customers.length + extraWaiting ? 'amber' : 'green'} sub={customers.length + extraWaiting ? `${customers.length + extraWaiting} esperan a una persona${more > 0 ? ` · +${more} en la lista` : ''}` : 'Nadie esperando'}>
          Sala de espera
        </Label>
      </group>
      {lounge.map((c, i) => (
        <Customer key={c.key} c={c} seat={LOUNGE[i]} lift={(2 - (i % 3)) * 0.62} onOpen={() => onOpenCustomer(c.key)} />
      ))}

      <OrbitControls target={[0, 0, 0]} enablePan={false} minPolarAngle={0.75} maxPolarAngle={1.05} minAzimuthAngle={0.2} maxAzimuthAngle={1.35} minZoom={14} maxZoom={120} />
    </>
  );
}

export interface OfficeSceneProps {
  people: ScenePerson[];
  robots: SceneRobot[];
  aiOn: boolean;
  aiTotal: number;
  customers: SceneCustomer[];
  extraWaiting: number;
  mood: 'day' | 'evening' | 'night';
  pixel: boolean; // drawn at low resolution and scaled up without smoothing (pixel-art look)
  onOpenCustomer: (key: string) => void;
  onOpenPerson: (key: string) => void;
  onOpenAi: () => void;
}

export default function OfficeScene(props: OfficeSceneProps) {
  // Pause drawing while the tab is hidden (saves battery).
  const [visible, setVisible] = React.useState(true);
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return (
    <Canvas
      key={props.pixel ? 'pixel' : 'smooth'}
      orthographic
      shadows
      dpr={props.pixel ? 0.5 : [1, 1.75]}
      frameloop={visible ? 'always' : 'never'}
      camera={{ position: [20, 18, 20], zoom: 40, near: -100, far: 200 }}
      gl={{ antialias: !props.pixel }}
      onCreated={({ gl }) => {
        gl.domElement.style.imageRendering = props.pixel ? 'pixelated' : 'auto';
      }}
    >
      <Scene {...props} />
    </Canvas>
  );
}
