"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, OrbitControls, RoundedBox } from "@react-three/drei";
import * as THREE from "three";

export type OfficeAgent = {
  id: string;
  name: string;
  kind: string;
  state: string;
  is_temporary?: boolean;
  current_activity?: string | null;
  purpose?: string;
  owner_name?: string | null;
  last_task_summary?: { summary?: string } | null;
  running_tasks?: number;
  waiting_approvals?: number;
};

type CameraPreset = "overview" | "workstations" | "conference" | "plan";

const PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number]; label: string }> = {
  overview: { pos: [12.5, 9.2, 13.0], target: [0, 0.7, 0.2], label: "Overview" },
  workstations: { pos: [5.2, 4.8, 7.6], target: [-1.4, 0.85, 0.4], label: "Workstations" },
  conference: { pos: [10.4, 4.5, 3.2], target: [3.7, 1.0, -2.5], label: "Conference" },
  plan: { pos: [0.01, 16.8, 3.4], target: [0, 0.3, 0], label: "Floor Plan" },
};

const STATE_COLOR: Record<string, string> = {
  idle: "#8b9a94",
  processing: "#2f6b8a",
  waiting_approval: "#c88a3b",
  collaborating: "#5d7344",
  failed: "#b24c38",
  disabled: "#9ca3a0",
  retired: "#bec4c1",
};

function makeOakFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#d9c8b1";
  ctx.fillRect(0, 0, 512, 512);
  const plankH = 32;
  for (let y = 0; y < 512; y += plankH) {
    const shade = (y / plankH) % 3 === 0 ? -6 : (y / plankH) % 2 === 0 ? 4 : 0;
    ctx.fillStyle = `rgb(${214 + shade}, ${196 + shade}, ${172 + shade})`;
    ctx.fillRect(0, y, 512, plankH - 1);
    ctx.fillStyle = "rgba(120,96,68,0.08)";
    for (let g = 0; g < 6; g++) {
      ctx.fillRect(0, y + 3 + g * 4.5, 512, 1);
    }
    const offset = ((y / plankH) * 137) % 256;
    ctx.fillStyle = "rgba(95,75,52,0.18)";
    ctx.fillRect(offset, y, 1, plankH);
    ctx.fillRect((offset + 256) % 512, y, 1, plankH);
    ctx.fillStyle = "rgba(95,75,52,0.14)";
    ctx.fillRect(0, y + plankH - 1, 512, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStoneTileTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#e6e4de";
  ctx.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 64) {
    for (let y = 0; y < 512; y += 64) {
      const tone = ((x + y) / 64) % 2 === 0 ? 232 : 227;
      ctx.fillStyle = `rgb(${tone}, ${tone - 1}, ${tone - 5})`;
      ctx.fillRect(x + 1, y + 1, 62, 62);
    }
  }
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = i % 2 === 0 ? "rgba(120,124,120,0.06)" : "rgba(255,255,255,0.22)";
    ctx.fillRect((i * 73) % 512, (i * 139) % 512, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeScreenTexture(accent: string, lines: string[], title = "BUILDMIND"): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#162229";
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 256, 22);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 11px sans-serif";
  ctx.fillText(title, 10, 15);

  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(10, 32, 72, 116);
  ctx.fillRect(92, 32, 154, 52);
  ctx.fillRect(92, 92, 154, 56);

  ctx.fillStyle = accent;
  const heights = [28, 42, 34, 50, 44, 62];
  heights.forEach((h, i) => {
    ctx.fillRect(104 + i * 22, 140 - h * 0.65, 14, h * 0.65);
  });

  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = "10px sans-serif";
  lines.slice(0, 3).forEach((ln, idx) => {
    ctx.fillText(ln.slice(0, 22), 100, 49 + idx * 14);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSkylineTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  // Warm golden-hour Dubai Marina sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "#7eb3cf");
  grad.addColorStop(0.55, "#cce3ec");
  grad.addColorStop(0.85, "#f7e6cf");
  grad.addColorStop(1, "#e8cfae");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Soft sun glow
  const sun = ctx.createRadialGradient(820, 290, 12, 820, 290, 220);
  sun.addColorStop(0, "rgba(255,248,225,0.95)");
  sun.addColorStop(1, "rgba(255,240,210,0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 1024, 512);

  // Distant tower silhouettes (glass reflection blues)
  const towers = [
    [20, 210, 62, "#8caab9"], [95, 160, 74, "#7f9fad"], [185, 250, 58, "#93b0be"],
    [255, 115, 68, "#7292a1"], [338, 195, 82, "#88a6b5"], [435, 145, 64, "#7898a8"],
    [515, 235, 76, "#91aebc"], [610, 95, 72, "#6c8c9c"], [698, 175, 86, "#85a4b3"],
    [800, 220, 66, "#9bb6c2"], [880, 150, 78, "#7c9bac"], [965, 240, 55, "#8daab8"],
  ] as const;
  for (const [x, y, w, col] of towers) {
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w, 512 - y);
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(x, y, w * 0.28, 512 - y);
    // Subtle window bands
    ctx.fillStyle = "rgba(255,250,235,0.22)";
    for (let wy = y + 18; wy < 490; wy += 16) {
      ctx.fillRect(x + 8, wy, w - 16, 4);
    }
  }
  // Calm Marina water reflection strip at horizon
  const water = ctx.createLinearGradient(0, 448, 0, 512);
  water.addColorStop(0, "#759eb0");
  water.addColorStop(1, "#4e7588");
  ctx.fillStyle = water;
  ctx.fillRect(0, 448, 1024, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function ProjectBrainCore({ position, activeCount }: { position: [number, number, number]; activeCount: number }) {
  const ring1 = useRef<THREE.Mesh>(null);
  const ring2 = useRef<THREE.Mesh>(null);
  const core = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const speed = activeCount > 0 ? 1.4 : 0.45;
    if (ring1.current) {
      ring1.current.rotation.z = t * speed;
      ring1.current.rotation.x = Math.PI * 0.35 + Math.sin(t * 0.7) * 0.15;
    }
    if (ring2.current) {
      ring2.current.rotation.y = -t * speed * 0.8;
      ring2.current.rotation.z = Math.PI * 0.22;
    }
    if (core.current) {
      core.current.rotation.y = t * 0.55;
      core.current.position.y = 1.18 + Math.sin(t * 2.1) * 0.055;
    }
  });

  return (
    <group position={position}>
      {/* Brushed architectural stone pedestal */}
      <mesh position={[0, 0.32, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.42, 0.5, 0.64, 32]} />
        <meshStandardMaterial color="#263238" roughness={0.35} metalness={0.45} />
      </mesh>
      <mesh position={[0, 0.65, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.3, 0.43, 36]} />
        <meshStandardMaterial color="#c8a363" emissive="#c8a363" emissiveIntensity={activeCount > 0 ? 0.6 : 0.2} metalness={0.85} roughness={0.22} />
      </mesh>
      {/* Translucent glass dome */}
      <mesh position={[0, 1.18, 0]}>
        <sphereGeometry args={[0.46, 32, 32]} />
        <meshStandardMaterial color="#a8d5e5" transparent opacity={0.14} roughness={0.08} metalness={0.1} />
      </mesh>
      {/* Rotating orbital rings */}
      <mesh ref={ring1} position={[0, 1.18, 0]}>
        <torusGeometry args={[0.38, 0.014, 12, 48]} />
        <meshStandardMaterial color="#2f6b8a" emissive="#4da2c9" emissiveIntensity={0.75} metalness={0.8} roughness={0.2} />
      </mesh>
      <mesh ref={ring2} position={[0, 1.18, 0]}>
        <torusGeometry args={[0.3, 0.012, 12, 48]} />
        <meshStandardMaterial color="#c8a363" emissive="#e3be7a" emissiveIntensity={0.65} metalness={0.85} roughness={0.2} />
      </mesh>
      {/* Glowing crystalline Project Brain core */}
      <mesh ref={core} position={[0, 1.18, 0]}>
        <octahedronGeometry args={[0.17, 0]} />
        <meshStandardMaterial color="#4da2c9" emissive="#2f8ab8" emissiveIntensity={activeCount > 0 ? 1.35 : 0.75} roughness={0.15} metalness={0.4} />
      </mesh>
      <pointLight position={[0, 1.35, 0]} intensity={activeCount > 0 ? 5.5 : 2.5} color="#7dc8e8" distance={4.5} />
    </group>
  );
}

function AgentDataLink({
  from,
  to,
  color,
  active,
  seed,
}: {
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  active: boolean;
  seed: number;
}) {
  const pulseRef = useRef<THREE.Mesh>(null);
  const { curve, geom } = useMemo(() => {
    const p0 = new THREE.Vector3(from[0], 0.035, from[2]);
    const p3 = new THREE.Vector3(to[0], 0.035, to[2]);
    const mid = new THREE.Vector3((p0.x + p3.x) / 2, 0.035, (p0.z + p3.z) / 2 + (seed % 2 === 0 ? 0.35 : -0.35));
    const c = new THREE.QuadraticBezierCurve3(p0, mid, p3);
    const g = new THREE.TubeGeometry(c, 28, active ? 0.022 : 0.012, 8, false);
    return { curve: c, geom: g };
  }, [from, to, active, seed]);

  useEffect(() => () => geom.dispose(), [geom]);

  useFrame((state) => {
    if (!pulseRef.current) return;
    const speed = active ? 0.48 : 0.16;
    const t = (state.clock.getElapsedTime() * speed + seed * 0.27) % 1;
    const pt = curve.getPoint(t);
    pulseRef.current.position.set(pt.x, 0.048, pt.z);
  });

  return (
    <group>
      <mesh geometry={geom}>
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={active ? 0.55 : 0.12} transparent opacity={active ? 0.65 : 0.22} />
      </mesh>
      <mesh ref={pulseRef}>
        <sphereGeometry args={[active ? 0.055 : 0.036, 12, 12]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={active ? 1.5 : 0.7} />
      </mesh>
    </group>
  );
}

function ArchitecturalPlanter({ position, scale = 1 }: { position: [number, number, number]; scale?: number }) {
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.24, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.24, 0.19, 0.48, 24]} />
        <meshStandardMaterial color="#d4d2cb" roughness={0.82} />
      </mesh>
      <mesh position={[0, 0.47, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.21, 24]} />
        <meshStandardMaterial color="#4a3e33" roughness={0.95} />
      </mesh>
      {/* Multi-stem foliage */}
      <mesh position={[0, 0.68, 0]} castShadow>
        <cylinderGeometry args={[0.022, 0.03, 0.46, 8]} />
        <meshStandardMaterial color="#5e4b3a" roughness={0.9} />
      </mesh>
      <mesh position={[-0.08, 0.62, 0.06]} rotation={[0.2, 0, 0.28]} castShadow>
        <cylinderGeometry args={[0.015, 0.02, 0.34, 8]} />
        <meshStandardMaterial color="#5e4b3a" roughness={0.9} />
      </mesh>
      <mesh position={[0.09, 0.64, -0.05]} rotation={[-0.18, 0, -0.24]} castShadow>
        <cylinderGeometry args={[0.015, 0.02, 0.36, 8]} />
        <meshStandardMaterial color="#5e4b3a" roughness={0.9} />
      </mesh>
      {[
        [0, 0.96, 0, 0.24, "#4e6340"],
        [-0.15, 0.82, 0.11, 0.18, "#60774f"],
        [0.16, 0.85, -0.08, 0.19, "#3e5233"],
        [0.05, 1.08, 0.09, 0.15, "#6b8259"],
      ].map(([x, y, z, r, col], idx) => (
        <mesh key={idx} position={[x as number, y as number, z as number]} castShadow>
          <dodecahedronGeometry args={[r as number, 1]} />
          <meshStandardMaterial color={col as string} roughness={0.86} />
        </mesh>
      ))}
    </group>
  );
}

function OfficeChair({ position, rotation = 0 }: { position: [number, number, number]; rotation?: number }) {
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      {/* Base */}
      <mesh position={[0, 0.06, 0]}>
        <cylinderGeometry args={[0.03, 0.03, 0.12, 10]} />
        <meshStandardMaterial color="#2a3338" metalness={0.7} roughness={0.3} />
      </mesh>
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh key={i} position={[0, 0.03, 0]} rotation={[0, (i * Math.PI * 2) / 5, 0]}>
          <boxGeometry args={[0.38, 0.025, 0.035]} />
          <meshStandardMaterial color="#2d373d" metalness={0.65} roughness={0.35} />
        </mesh>
      ))}
      <mesh position={[0, 0.2, 0]}>
        <cylinderGeometry args={[0.028, 0.028, 0.28, 10]} />
        <meshStandardMaterial color="#3c464d" metalness={0.7} roughness={0.28} />
      </mesh>
      <RoundedBox args={[0.42, 0.065, 0.4]} radius={0.025} position={[0, 0.36, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#2c3a42" roughness={0.72} />
      </RoundedBox>
      <RoundedBox args={[0.4, 0.46, 0.055]} radius={0.025} position={[0, 0.62, 0.18]} rotation={[-0.08, 0, 0]} castShadow>
        <meshStandardMaterial color="#26333a" roughness={0.74} />
      </RoundedBox>
    </group>
  );
}

function Workstation({
  position,
  accent,
  active,
  screenTexture,
  isPersonal,
}: {
  position: [number, number, number];
  accent: string;
  active: boolean;
  screenTexture: THREE.CanvasTexture;
  isPersonal: boolean;
}) {
  return (
    <group position={position}>
      {/* Oak tabletop */}
      <RoundedBox args={[1.48, 0.055, 0.74]} radius={0.018} position={[0, 0.68, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={isPersonal ? "#c8ab87" : "#f2f1ec"} roughness={0.58} metalness={0.04} />
      </RoundedBox>
      {/* Matte steel legs */}
      {[-0.66, 0.66].map((x, idx) => (
        <group key={idx}>
          <mesh position={[x, 0.33, -0.28]} castShadow>
            <boxGeometry args={[0.045, 0.66, 0.045]} />
            <meshStandardMaterial color="#2a353b" metalness={0.55} roughness={0.38} />
          </mesh>
          <mesh position={[x, 0.33, 0.28]} castShadow>
            <boxGeometry args={[0.045, 0.66, 0.045]} />
            <meshStandardMaterial color="#2a353b" metalness={0.55} roughness={0.38} />
          </mesh>
          <mesh position={[x, 0.025, 0]}>
            <boxGeometry args={[0.05, 0.04, 0.62]} />
            <meshStandardMaterial color="#242e34" metalness={0.6} roughness={0.35} />
          </mesh>
        </group>
      ))}
      {/* Acoustic privacy screen */}
      <RoundedBox args={[1.44, 0.36, 0.035]} radius={0.012} position={[0, 0.88, -0.35]} castShadow>
        <meshStandardMaterial color={isPersonal ? "#354b56" : "#495742"} roughness={0.92} />
      </RoundedBox>
      {/* Dual monitors */}
      {[-0.25, 0.25].map((mx, i) => (
        <group key={i} position={[mx, 0.9, -0.14]} rotation={[0, i === 0 ? 0.14 : -0.14, 0]}>
          <mesh castShadow>
            <boxGeometry args={[0.46, 0.29, 0.022]} />
            <meshStandardMaterial color="#1f282e" metalness={0.4} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0, 0.012]}>
            <planeGeometry args={[0.43, 0.26]} />
            <meshStandardMaterial
              map={screenTexture}
              emissive={active ? accent : "#3c5e70"}
              emissiveIntensity={active ? 0.48 : 0.16}
              roughness={0.25}
            />
          </mesh>
        </group>
      ))}
      {/* Monitor stand bar */}
      <mesh position={[0, 0.76, -0.18]}>
        <boxGeometry args={[0.56, 0.12, 0.03]} />
        <meshStandardMaterial color="#2d3940" metalness={0.65} roughness={0.3} />
      </mesh>
      {/* Keyboard & pad */}
      <mesh position={[0, 0.713, 0.13]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.62, 0.24]} />
        <meshStandardMaterial color="#2a353b" roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.718, 0.12]}>
        <boxGeometry args={[0.34, 0.012, 0.11]} />
        <meshStandardMaterial color="#e6e7e4" roughness={0.4} />
      </mesh>
      {/* Desk lamp */}
      <group position={[-0.58, 0.71, -0.16]}>
        <mesh position={[0, 0.015, 0]}>
          <cylinderGeometry args={[0.06, 0.07, 0.03, 14]} />
          <meshStandardMaterial color="#b9935a" metalness={0.75} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0.2, 0]} rotation={[0.1, 0, -0.15]}>
          <cylinderGeometry args={[0.01, 0.01, 0.4, 8]} />
          <meshStandardMaterial color="#2a353b" metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[0.07, 0.37, 0.02]}>
          <cylinderGeometry args={[0.04, 0.08, 0.06, 14]} />
          <meshStandardMaterial color="#b9935a" emissive="#ffe1a8" emissiveIntensity={active ? 0.9 : 0.3} metalness={0.6} roughness={0.3} />
        </mesh>
      </group>
      {/* Brass status strip along front edge */}
      <mesh position={[0, 0.68, 0.372]}>
        <boxGeometry args={[0.32, 0.016, 0.01]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={active ? 0.8 : 0.25} />
      </mesh>
      {/* Ceramic coffee cup */}
      <group position={[0.56, 0.71, 0.14]}>
        <mesh position={[0, 0.042, 0]} castShadow>
          <cylinderGeometry args={[0.032, 0.026, 0.084, 16]} />
          <meshStandardMaterial color="#f5f2eb" roughness={0.35} />
        </mesh>
        <mesh position={[0, 0.079, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.027, 16]} />
          <meshStandardMaterial color="#4a3222" roughness={0.5} />
        </mesh>
      </group>
      {/* Rolled architectural blueprint sheet on personal desk */}
      {isPersonal && (
        <group position={[0.5, 0.73, -0.16]} rotation={[0, 0.35, Math.PI / 2]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.028, 0.028, 0.34, 16]} />
            <meshStandardMaterial color="#edf3f6" roughness={0.85} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[0.031, 0.031, 0.035, 16]} />
            <meshStandardMaterial color="#c8a363" metalness={0.75} roughness={0.3} />
          </mesh>
        </group>
      )}
      {/* Chair behind desk */}
      <OfficeChair position={[0, 0, 0.66]} />
    </group>
  );
}

function AgentFigure({
  agent,
  position,
  selected,
  onSelect,
  onHover,
}: {
  agent: OfficeAgent;
  position: [number, number, number];
  selected: boolean;
  onSelect: (agent: OfficeAgent) => void;
  onHover: (agent: OfficeAgent | null) => void;
}) {
  const group = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const orbitRef = useRef<THREE.Mesh>(null);
  const color = STATE_COLOR[agent.state] || STATE_COLOR.idle;
  const working = agent.state === "processing";
  const waiting = agent.state === "waiting_approval";

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    if (group.current) {
      group.current.position.y = position[1] + (working ? Math.sin(t * 3.6 + position[0]) * 0.025 : 0);
    }
    if (ringRef.current) {
      const s = selected ? 1.18 + Math.sin(t * 3) * 0.04 : working || waiting ? 1.0 + Math.sin(t * 3.5) * 0.08 : 1;
      ringRef.current.scale.set(s, s, 1);
    }
    if (orbitRef.current) {
      orbitRef.current.rotation.z = t * 1.8;
    }
  });

  return (
    <group
      position={position}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(agent);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover(agent);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        onHover(null);
        document.body.style.cursor = "auto";
      }}
    >
      {/* Status base ring */}
      <mesh ref={ringRef} position={[0, 0.022, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.31, selected ? 0.39 : 0.355, 48]} />
        <meshBasicMaterial color={selected ? "#1e2a31" : agent.is_temporary ? "#2f8ab8" : color} transparent opacity={selected ? 0.92 : agent.is_temporary ? 0.88 : working || waiting ? 0.78 : 0.4} side={THREE.DoubleSide} />
      </mesh>
      {(working || agent.is_temporary) && (
        <mesh ref={orbitRef} position={[0, 0.028, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.42, 0.455, 32, 1, 0, Math.PI * 0.75]} />
          <meshBasicMaterial color={agent.is_temporary ? "#2f8ab8" : color} transparent opacity={0.95} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Sculpted architectural scale-model figurine */}
      <group ref={group}>
        {/* Torso */}
        <mesh position={[0, 0.54, 0]} castShadow>
          <cylinderGeometry args={[0.135, 0.19, 0.46, 24]} />
          <meshStandardMaterial color={color} roughness={0.42} metalness={0.12} />
        </mesh>
        {/* Shoulders bevel */}
        <mesh position={[0, 0.77, 0]} castShadow>
          <sphereGeometry args={[0.136, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
          <meshStandardMaterial color={color} roughness={0.42} metalness={0.12} />
        </mesh>
        {/* Brushed metal collar */}
        <mesh position={[0, 0.88, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.075, 0.015, 12, 24]} />
          <meshStandardMaterial color={agent.kind === "personal" ? "#c8a363" : "#d0d6d8"} metalness={0.85} roughness={0.22} />
        </mesh>
        {/* Head */}
        <mesh position={[0, 1.0, 0]} castShadow>
          <sphereGeometry args={[0.115, 28, 28]} />
          <meshStandardMaterial color="#f1eee8" roughness={0.38} metalness={0.05} />
        </mesh>
      </group>
    </group>
  );
}

function ConferenceRoom({ screenTex }: { screenTex: THREE.CanvasTexture }) {
  return (
    <group position={[3.9, 0, -2.5]}>
      {/* Dark carpet inlay */}
      <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[4.8, 4.1]} />
        <meshStandardMaterial color="#3c4a4f" roughness={0.96} />
      </mesh>
      {/* Conference table */}
      <RoundedBox args={[2.8, 0.065, 1.25]} radius={0.03} position={[0, 0.72, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#6e543e" roughness={0.42} metalness={0.08} />
      </RoundedBox>
      {[-0.95, 0.95].map((tx, i) => (
        <mesh key={i} position={[tx, 0.35, 0]} castShadow>
          <cylinderGeometry args={[0.14, 0.22, 0.7, 16]} />
          <meshStandardMaterial color="#252f35" metalness={0.65} roughness={0.35} />
        </mesh>
      ))}
      {/* Blueprint sheets & tablet on conference table */}
      <mesh position={[-0.35, 0.758, 0.04]} rotation={[-Math.PI / 2, 0, 0.08]}>
        <planeGeometry args={[0.72, 0.48]} />
        <meshStandardMaterial color="#e8f1f5" roughness={0.85} />
      </mesh>
      <mesh position={[0.68, 0.758, -0.1]} rotation={[-Math.PI / 2, 0, -0.22]}>
        <boxGeometry args={[0.28, 0.2, 0.012]} />
        <meshStandardMaterial color="#1f282e" metalness={0.5} roughness={0.3} />
      </mesh>
      {/* Conference table subtle perimeter warm strip */}
      <mesh position={[0, 0.69, 0]}>
        <boxGeometry args={[2.5, 0.014, 1.0]} />
        <meshStandardMaterial color="#e3be7a" emissive="#f4d493" emissiveIntensity={0.35} />
      </mesh>
      {/* Chairs around table */}
      {[-0.85, 0, 0.85].map((cx, i) => (
        <group key={i}>
          <OfficeChair position={[cx, 0, 0.86]} />
          <OfficeChair position={[cx, 0, -0.86]} rotation={Math.PI} />
        </group>
      ))}
      {/* Glass partition walls + black aluminum mullions */}
      <mesh position={[-2.4, 1.45, 0]}>
        <boxGeometry args={[0.04, 2.9, 4.1]} />
        <meshStandardMaterial color="#b7d0d8" transparent opacity={0.22} roughness={0.1} metalness={0.2} />
      </mesh>
      <mesh position={[0, 1.45, 2.05]}>
        <boxGeometry args={[4.8, 2.9, 0.04]} />
        <meshStandardMaterial color="#b7d0d8" transparent opacity={0.22} roughness={0.1} metalness={0.2} />
      </mesh>
      {/* Vertical mullions */}
      {[-2.4, -0.8, 0.8, 2.4].map((mx, i) => (
        <mesh key={i} position={[mx, 1.45, 2.05]}>
          <boxGeometry args={[0.055, 2.9, 0.06]} />
          <meshStandardMaterial color="#1f2a30" metalness={0.6} roughness={0.35} />
        </mesh>
      ))}
      <mesh position={[0, 2.9, 2.05]}>
        <boxGeometry args={[4.88, 0.06, 0.065]} />
        <meshStandardMaterial color="#1f2a30" metalness={0.6} roughness={0.35} />
      </mesh>
      <mesh position={[-2.4, 2.9, 0]}>
        <boxGeometry args={[0.065, 0.06, 4.16]} />
        <meshStandardMaterial color="#1f2a30" metalness={0.6} roughness={0.35} />
      </mesh>
      {/* Presentation display on back wall */}
      <mesh position={[0, 1.75, -1.96]}>
        <boxGeometry args={[2.5, 1.35, 0.05]} />
        <meshStandardMaterial color="#1a242a" metalness={0.5} roughness={0.3} />
      </mesh>
      <mesh position={[0, 1.75, -1.93]}>
        <planeGeometry args={[2.35, 1.22]} />
        <meshStandardMaterial map={screenTex} emissive="#2f6b8a" emissiveIntensity={0.28} roughness={0.25} />
      </mesh>
    </group>
  );
}

function ArchitecturalShell({
  oakTex,
  stoneTex,
  boardTex,
  confTex,
  skylineTex,
}: {
  oakTex: THREE.CanvasTexture;
  stoneTex: THREE.CanvasTexture;
  boardTex: THREE.CanvasTexture;
  confTex: THREE.CanvasTexture;
  skylineTex: THREE.CanvasTexture;
}) {
  return (
    <group>
      {/* Stepped architectural plinth */}
      <RoundedBox args={[14.4, 0.28, 10.6]} radius={0.08} position={[0, -0.15, 0]} receiveShadow>
        <meshStandardMaterial color="#2a353b" roughness={0.65} metalness={0.18} />
      </RoundedBox>
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[14.0, 10.2]} />
        <meshStandardMaterial map={stoneTex} roughness={0.85} />
      </mesh>
      {/* Warm oak studio rug zone for workstations */}
      <mesh position={[-2.1, 0.008, 0.6]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[8.8, 7.6]} />
        <meshStandardMaterial map={oakTex} roughness={0.76} />
      </mesh>
      {/* Crisp brass transition strip */}
      <mesh position={[2.32, 0.011, 0.6]}>
        <boxGeometry args={[0.04, 0.01, 7.6]} />
        <meshStandardMaterial color="#b9935a" metalness={0.75} roughness={0.3} />
      </mesh>

      {/* Back wall */}
      <mesh position={[0, 1.75, -5.08]} receiveShadow>
        <boxGeometry args={[14.4, 3.5, 0.16]} />
        <meshStandardMaterial color="#f5f4ef" roughness={0.9} />
      </mesh>
      {/* Timber acoustic slat feature wall behind workstation zone */}
      {Array.from({ length: 18 }).map((_, i) => (
        <mesh key={i} position={[-6.4 + i * 0.24, 1.75, -4.97]} castShadow>
          <boxGeometry args={[0.09, 3.4, 0.06]} />
          <meshStandardMaterial color="#b89368" roughness={0.72} />
        </mesh>
      ))}
      {/* Left wall with panoramic glass window */}
      <mesh position={[-7.08, 1.75, 0]} receiveShadow>
        <boxGeometry args={[0.16, 3.5, 10.4]} />
        <meshStandardMaterial color="#eff1ee" roughness={0.9} />
      </mesh>
      <mesh position={[-6.97, 1.9, 1.4]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[4.8, 2.15]} />
        <meshStandardMaterial map={skylineTex} emissive="#dceef5" emissiveMap={skylineTex} emissiveIntensity={0.52} roughness={0.14} />
      </mesh>
      {[-0.95, 0.6, 2.15, 3.75].map((wz, i) => (
        <mesh key={i} position={[-6.95, 1.9, wz]}>
          <boxGeometry args={[0.05, 1.98, 0.06]} />
          <meshStandardMaterial color="#1f2a30" metalness={0.6} roughness={0.35} />
        </mesh>
      ))}
      {/* Baseboard skirting */}
      <mesh position={[0, 0.08, -4.99]}>
        <boxGeometry args={[14.0, 0.16, 0.03]} />
        <meshStandardMaterial color="#2a353b" roughness={0.6} />
      </mesh>
      <mesh position={[-6.99, 0.08, 0]}>
        <boxGeometry args={[0.03, 0.16, 10.0]} />
        <meshStandardMaterial color="#2a353b" roughness={0.6} />
      </mesh>

      {/* Command KPI Wall Screen */}
      <mesh position={[-0.1, 1.95, -4.95]}>
        <boxGeometry args={[3.1, 1.55, 0.05]} />
        <meshStandardMaterial color="#1d272d" metalness={0.45} roughness={0.35} />
      </mesh>
      <mesh position={[-0.1, 1.95, -4.92]}>
        <planeGeometry args={[2.92, 1.4]} />
        <meshStandardMaterial map={boardTex} emissive="#2f6b8a" emissiveIntensity={0.22} roughness={0.28} />
      </mesh>

      {/* Overhead suspended linear LED pendants */}
      {[-3.4, -0.8].map((lx, i) => (
        <group key={i} position={[lx, 3.25, 0.6]}>
          <mesh>
            <boxGeometry args={[0.09, 0.05, 6.2]} />
            <meshStandardMaterial color="#1f2a30" metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh position={[0, -0.028, 0]}>
            <boxGeometry args={[0.06, 0.01, 6.1]} />
            <meshStandardMaterial color="#ffffff" emissive="#fff8e8" emissiveIntensity={0.9} />
          </mesh>
        </group>
      ))}

      {/* Conference room */}
      <ConferenceRoom screenTex={confTex} />

      {/* Architectural concrete planters */}
      <ArchitecturalPlanter position={[-6.2, 0, 4.35]} scale={1.1} />
      <ArchitecturalPlanter position={[6.25, 0, 4.35]} scale={1.0} />
      <ArchitecturalPlanter position={[1.45, 0, -4.45]} scale={0.85} />
    </group>
  );
}

function CameraRig({ preset, controlsRef }: { preset: CameraPreset | null; controlsRef: React.RefObject<any> }) {
  const { camera } = useThree();
  const goalPos = useRef<THREE.Vector3 | null>(null);
  const goalTarget = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    if (!preset) return;
    goalPos.current = new THREE.Vector3(...PRESETS[preset].pos);
    goalTarget.current = new THREE.Vector3(...PRESETS[preset].target);
  }, [preset]);

  useFrame(() => {
    if (!goalPos.current || !goalTarget.current || !controlsRef.current) return;
    camera.position.lerp(goalPos.current, 0.08);
    controlsRef.current.target.lerp(goalTarget.current, 0.08);
    controlsRef.current.update();
    if (camera.position.distanceTo(goalPos.current) < 0.06) {
      goalPos.current = null;
      goalTarget.current = null;
    }
  });

  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const cancel = () => {
      goalPos.current = null;
      goalTarget.current = null;
    };
    ctrl.addEventListener("start", cancel);
    return () => ctrl.removeEventListener("start", cancel);
  }, [controlsRef]);

  return null;
}

function Scene({
  agents,
  selectedId,
  onSelect,
  onHover,
  preset,
  autoOrbit,
  projectCode,
  pendingCount,
}: {
  agents: OfficeAgent[];
  selectedId: string | null;
  onSelect: (a: OfficeAgent) => void;
  onHover: (a: OfficeAgent | null) => void;
  preset: CameraPreset | null;
  autoOrbit: boolean;
  projectCode: string;
  pendingCount: number;
}) {
  const controlsRef = useRef<any>(null);

  const oakTex = useMemo(() => makeOakFloorTexture(), []);
  const stoneTex = useMemo(() => makeStoneTileTexture(), []);
  const skylineTex = useMemo(() => makeSkylineTexture(), []);
  const personalScreen = useMemo(() => makeScreenTexture("#2f6b8a", ["Personal Agent", "Tool-Calling: LIVE", "RAG Citations: ON"], "AGENT DESK"), []);
  const specialistScreen = useMemo(() => makeScreenTexture("#5d7344", ["Specialist Pod", "BOQ / WIR / IPC", "Audit Ready"], "SPECIALIST"), []);
  const boardTex = useMemo(
    () =>
      makeScreenTexture(
        "#2f6b8a",
        [`Project: ${projectCode || "BUILDMIND"}`, `Agents Active: ${agents.length}`, `Pending Approvals: ${pendingCount}`],
        "COMMAND WALL",
      ),
    [projectCode, agents.length, pendingCount],
  );
  const confTex = useMemo(
    () => makeScreenTexture("#1e2a31", ["Executive Review", "Approval Chains", "Commercial Sync"], "BRIEFING ROOM"),
    [],
  );

  useEffect(() => {
    return () => {
      oakTex.dispose();
      stoneTex.dispose();
      skylineTex.dispose();
      personalScreen.dispose();
      specialistScreen.dispose();
      boardTex.dispose();
      confTex.dispose();
    };
  }, [oakTex, stoneTex, skylineTex, personalScreen, specialistScreen, boardTex, confTex]);

  const placements = useMemo(() => {
    const personal = agents.filter((a) => a.kind === "personal");
    const specialists = agents.filter((a) => a.kind !== "personal");
    const out: { agent: OfficeAgent; pos: [number, number, number] }[] = [];

    personal.slice(0, 6).forEach((agent, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      out.push({ agent, pos: [-4.7 + col * 2.55, 0, 2.5 - row * 2.25] });
    });

    specialists.slice(0, 9).forEach((agent, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      out.push({ agent, pos: [-4.7 + col * 2.55, 0, -2.05 - row * 1.45] });
    });

    return out;
  }, [agents]);

  const brainPos: [number, number, number] = [3.65, 0, 2.35];
  const activeCount = agents.filter((a) => a.state === "processing" || a.state === "collaborating" || a.state === "waiting_approval").length;

  return (
    <>
      <color attach="background" args={["#e4eaec"]} />
      <fog attach="fog" args={["#e4eaec", 26, 52]} />

      <ambientLight intensity={0.56} />
      <hemisphereLight args={["#f7fbff", "#c9c4b8", 0.58]} />
      <directionalLight
        position={[9, 14, 8]}
        intensity={2.4}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-12}
        shadow-camera-right={12}
        shadow-camera-top={12}
        shadow-camera-bottom={-12}
        shadow-bias={-0.0003}
        color="#fff6e6"
      />
      <directionalLight position={[-10, 6, -6]} intensity={0.72} color="#bfe0f2" />
      <pointLight position={[-3.2, 3.0, 1.5]} intensity={10} color="#fff2d8" distance={11} />
      <pointLight position={[3.9, 2.8, -2.5]} intensity={8} color="#eef6fb" distance={9} />

      <ArchitecturalShell oakTex={oakTex} stoneTex={stoneTex} boardTex={boardTex} confTex={confTex} skylineTex={skylineTex} />
      <ProjectBrainCore position={brainPos} activeCount={activeCount} />

      {placements.map(({ agent, pos }, idx) => {
        const accent = STATE_COLOR[agent.state] || STATE_COLOR.idle;
        const active = agent.state === "processing" || agent.state === "waiting_approval" || agent.state === "collaborating";
        const isPersonal = agent.kind === "personal";
        return (
          <group key={agent.id}>
            <AgentDataLink from={pos} to={brainPos} color={accent} active={active} seed={idx} />
            <group position={pos}>
              <Workstation
                position={[0, 0, -0.45]}
                accent={accent}
                active={active}
                screenTexture={isPersonal ? personalScreen : specialistScreen}
                isPersonal={isPersonal}
              />
              <AgentFigure
                agent={agent}
                position={[0, 0, 0.28]}
                selected={selectedId === agent.id}
                onSelect={onSelect}
                onHover={onHover}
              />
            </group>
          </group>
        );
      })}

      <ContactShadows position={[0, 0.012, 0]} opacity={0.34} scale={18} blur={2.1} far={4.5} color="#263136" />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.07}
        autoRotate={autoOrbit}
        autoRotateSpeed={0.38}
        minDistance={5}
        maxDistance={23}
        minPolarAngle={0.28}
        maxPolarAngle={1.36}
        target={[0, 0.7, 0.2]}
      />
      <CameraRig preset={preset} controlsRef={controlsRef} />
    </>
  );
}

export default function AgentsOfficeScene({
  agents,
  selectedId,
  onSelect,
  projectCode = "PROJECT",
  pendingCount = 0,
}: {
  agents: OfficeAgent[];
  selectedId: string | null;
  onSelect: (a: OfficeAgent) => void;
  projectCode?: string;
  pendingCount?: number;
}) {
  const [preset, setPreset] = useState<CameraPreset | null>("overview");
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [hoveredAgent, setHoveredAgent] = useState<OfficeAgent | null>(null);
  const workingCount = agents.filter((a) => a.state === "processing").length;
  const waitingCount = agents.filter((a) => a.state === "waiting_approval").length;
  const hudAgent = hoveredAgent || agents.find((a) => a.id === selectedId) || null;

  return (
    <div className="relative h-full w-full select-none">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: PRESETS.overview.pos, fov: 35 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.04 }}
      >
        <Scene
          agents={agents}
          selectedId={selectedId}
          onSelect={onSelect}
          onHover={setHoveredAgent}
          preset={preset}
          autoOrbit={autoOrbit}
          projectCode={projectCode}
          pendingCount={pendingCount}
        />
      </Canvas>

      {/* Top-left live telemetry HUD */}
      <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-lg border border-white/60 bg-white/80 px-3 py-1.5 text-[11px] shadow-sm backdrop-blur-md">
        <span className={`h-2 w-2 rounded-full ${workingCount > 0 ? "animate-pulse bg-[#2f6b8a]" : "bg-[#5d7344]"}`} />
        <span className="font-semibold text-[#1e2a31]">{projectCode}</span>
        <span className="text-[#8a948c]">|</span>
        <span className="text-[#4a5552]">{agents.length} agents</span>
        {agents.some((a) => a.is_temporary) && (
          <span className="font-medium text-[#2f8ab8]">· {agents.filter((a) => a.is_temporary).length} temp</span>
        )}
        {workingCount > 0 && <span className="font-medium text-[#2f6b8a]">· {workingCount} working</span>}
        {waitingCount > 0 && <span className="font-medium text-[#c88a3b]">· {waitingCount} awaiting approval</span>}
      </div>

      {/* Top-right zero-portal DOM hover/selection card */}
      {hudAgent && (
        <div className="pointer-events-none absolute right-3 top-3 max-w-[260px] rounded-lg border border-white/60 bg-white/92 px-3 py-2 text-[11px] shadow-md backdrop-blur-md">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: hudAgent.is_temporary ? "#2f8ab8" : STATE_COLOR[hudAgent.state] || STATE_COLOR.idle }} />
            <p className="truncate font-semibold text-[#1e2a31]">{hudAgent.name}</p>
            {hudAgent.is_temporary && (
              <span className="shrink-0 rounded bg-[#e3f2f8] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#246685]">Temp</span>
            )}
          </div>
          <p className="mt-0.5 text-[10px] capitalize text-[#5d6864]">
            {hudAgent.state.replace(/_/g, " ")} · {hudAgent.kind}
          </p>
          {hudAgent.current_activity && (
            <p className="mt-1 line-clamp-2 text-[10px] font-medium text-[#2f6b8a]">
              Now: {hudAgent.current_activity}
            </p>
          )}
          {!hudAgent.current_activity && hudAgent.last_task_summary?.summary && (
            <p className="mt-1 line-clamp-2 text-[10px] text-[#6d7673]">{hudAgent.last_task_summary.summary}</p>
          )}
        </div>
      )}

      {/* Bottom-center camera preset pills */}
      <div className="absolute bottom-3 left-1/2 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1 rounded-full border border-white/60 bg-white/85 p-1 shadow-sm backdrop-blur-md">
        {(Object.keys(PRESETS) as CameraPreset[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setPreset(key)}
            className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
              preset === key ? "bg-[#1e2a31] text-white" : "text-[#4a5552] hover:bg-[#e8ecea]"
            }`}
          >
            {PRESETS[key].label}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-[#d6dad6]" />
        <button
          type="button"
          onClick={() => setAutoOrbit((v) => !v)}
          className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
            autoOrbit ? "bg-[#2f6b8a] text-white" : "text-[#4a5552] hover:bg-[#e8ecea]"
          }`}
        >
          {autoOrbit ? "Orbit On" : "Orbit"}
        </button>
      </div>
    </div>
  );
}
