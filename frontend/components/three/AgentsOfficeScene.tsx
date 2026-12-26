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
  overview: { pos: [10.4, 6.8, 10.9], target: [-0.3, 0.72, 0.6], label: "Overview" },
  workstations: { pos: [4.6, 4.1, 6.8], target: [-1.4, 0.85, 0.5], label: "Workstations" },
  conference: { pos: [9.8, 4.2, 3.0], target: [3.7, 1.0, -2.5], label: "Conference" },
  plan: { pos: [0.01, 15.8, 3.2], target: [0, 0.3, 0.2], label: "Floor Plan" },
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

function CoffeeBar({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      {/* Oak & dark marble espresso counter */}
      <RoundedBox args={[2.3, 0.88, 0.68]} radius={0.03} position={[0, 0.44, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#3c2f25" roughness={0.55} />
      </RoundedBox>
      <RoundedBox args={[2.36, 0.06, 0.74]} radius={0.02} position={[0, 0.9, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#ece8df" roughness={0.28} metalness={0.08} />
      </RoundedBox>
      {/* Warm under-counter LED strip */}
      <mesh position={[0, 0.84, -0.345]}>
        <boxGeometry args={[2.0, 0.02, 0.015]} />
        <meshStandardMaterial color="#ffd588" emissive="#ffb84d" emissiveIntensity={1.1} />
      </mesh>
      {/* Matte-black commercial espresso machine */}
      <RoundedBox args={[0.56, 0.42, 0.36]} radius={0.025} position={[-0.45, 1.13, 0.04]} castShadow>
        <meshStandardMaterial color="#1f272c" metalness={0.62} roughness={0.28} />
      </RoundedBox>
      <mesh position={[-0.45, 1.14, -0.15]}>
        <boxGeometry args={[0.42, 0.14, 0.04]} />
        <meshStandardMaterial color="#c9cfd1" metalness={0.85} roughness={0.2} />
      </mesh>
      <mesh position={[-0.45, 0.98, -0.15]}>
        <boxGeometry args={[0.5, 0.03, 0.14]} />
        <meshStandardMaterial color="#9ea8ad" metalness={0.85} roughness={0.25} />
      </mesh>
      {/* Warm amber indicator dot */}
      <mesh position={[-0.24, 1.25, -0.145]}>
        <sphereGeometry args={[0.018, 12, 12]} />
        <meshStandardMaterial color="#ffbe55" emissive="#ffaa2b" emissiveIntensity={1.8} />
      </mesh>
      {/* Coffee grinder */}
      <mesh position={[0.02, 1.12, 0.06]} castShadow>
        <cylinderGeometry args={[0.08, 0.095, 0.38, 16]} />
        <meshStandardMaterial color="#2a3338" metalness={0.5} roughness={0.35} />
      </mesh>
      <mesh position={[0.02, 1.38, 0.06]}>
        <cylinderGeometry args={[0.095, 0.055, 0.16, 16]} />
        <meshStandardMaterial color="#9c6b43" transparent opacity={0.82} roughness={0.2} />
      </mesh>
      {/* Stack of crisp ceramic coffee mugs */}
      {[[0.46, 0.98, 0], [0.60, 0.98, 0.05], [0.53, 0.98, -0.12], [0.53, 1.07, -0.02]].map(([mx, my, mz], i) => (
        <mesh key={i} position={[mx, my, mz]} castShadow>
          <cylinderGeometry args={[0.038, 0.03, 0.09, 14]} />
          <meshStandardMaterial color={i % 2 === 0 ? "#f7f4ec" : "#38bdf8"} roughness={0.3} />
        </mesh>
      ))}
      {/* Glass water carafe */}
      <mesh position={[0.85, 1.06, 0.02]} castShadow>
        <cylinderGeometry args={[0.05, 0.075, 0.24, 16]} />
        <meshStandardMaterial color="#cdeaf5" transparent opacity={0.62} roughness={0.08} metalness={0.1} />
      </mesh>
    </group>
  );
}

const EXEC_ATTIRE: { suit: string; pants: string; tie: string; hair: string; skin: string; style: "short" | "updo" | "side" }[] = [
  { suit: "#1B2A41", pants: "#111A28", tie: "#B8893A", hair: "#241913", skin: "#E7C5A8", style: "side" },
  { suit: "#2A323B", pants: "#1A2026", tie: "#8C2D38", hair: "#1D1A18", skin: "#D9B08C", style: "short" },
  { suit: "#7B5B3E", pants: "#2B2521", tie: "#1F3B4D", hair: "#322218", skin: "#EBC9AE", style: "updo" },
  { suit: "#1B3B46", pants: "#12262D", tie: "#C99A45", hair: "#1E1916", skin: "#C89D7A", style: "short" },
  { suit: "#3A2C27", pants: "#221A17", tie: "#2D5B6B", hair: "#2B1E17", skin: "#ECCBB0", style: "updo" },
  { suit: "#223930", pants: "#16241F", tie: "#B8893A", hair: "#1A1817", skin: "#DFB898", style: "side" },
  { suit: "#4F232E", pants: "#2A161B", tie: "#D4AF6A", hair: "#241914", skin: "#D2A684", style: "updo" },
];
const VIBRANT_SUITS = EXEC_ATTIRE.map((a) => a.suit);

function AgentFigure({
  agent,
  homePos,
  index,
  selected,
  onSelect,
  onHover,
}: {
  agent: OfficeAgent;
  homePos: [number, number, number];
  index: number;
  selected: boolean;
  onSelect: (agent: OfficeAgent) => void;
  onHover: (agent: OfficeAgent | null) => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const orbitRef = useRef<THREE.Mesh>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const cupRef = useRef<THREE.Group>(null);
  const chatRef = useRef<THREE.Group>(null);

  const attire = EXEC_ATTIRE[index % EXEC_ATTIRE.length];
  const statusColor = STATE_COLOR[agent.state] || STATE_COLOR.idle;
  const suitColor = agent.state === "failed" ? "#7F1D1D" : agent.is_temporary ? "#1E4E68" : attire.suit;
  const working = agent.state === "processing";
  const waiting = agent.state === "waiting_approval";

  // Living autonomous office spots (absolute world coordinates!)
  const deskSpot = useMemo(() => new THREE.Vector3(homePos[0], 0, homePos[2] + 0.28), [homePos]);
  const coffeeSpots = useMemo(
    () => [
      new THREE.Vector3(-2.1 + (index % 3) * 0.6, 0, 3.62),
      new THREE.Vector3(-1.35 + (index % 2) * 0.65, 0, 3.55),
    ],
    [index],
  );
  const huddleSpots = useMemo(
    () => [
      new THREE.Vector3(0.35, 0, 1.95),
      new THREE.Vector3(2.15, 0, 1.65),
      new THREE.Vector3(1.25, 0, 0.72),
      new THREE.Vector3(3.15, 0, -0.95),
      new THREE.Vector3(4.55, 0, -0.95),
    ],
    [],
  );

  // Staggered routine schedule so at ANY moment some work, some get coffee, some chat!
  const routine = useMemo(() => {
    const cSpot = coffeeSpots[index % coffeeSpots.length];
    const hSpot = huddleSpots[index % huddleSpots.length];
    const hLook = huddleSpots[(index + 1) % huddleSpots.length];
    const phase = (index * 4.7) % 24;
    return { cSpot, hSpot, hLook, phase };
  }, [coffeeSpots, huddleSpots, index]);

  const curPos = useRef(deskSpot.clone());
  const curYaw = useRef(Math.PI);

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime();
    const dt = Math.min(delta, 0.05);

    let target = deskSpot;
    let faceTarget: THREE.Vector3 | null = null;
    let mode: "desk" | "walk" | "coffee" | "chat" = "desk";

    if (!working && !waiting) {
      // 24s lively looping office life cycle per free agent!
      const cyc = (t + routine.phase) % 24;
      if (cyc < 7.0) {
        // Working / typing at desk
        target = deskSpot;
        mode = "desk";
      } else if (cyc < 14.5) {
        // Stroll to espresso bar & sip coffee!
        target = routine.cSpot;
        faceTarget = new THREE.Vector3(-1.5, 0, 4.35);
        mode = "coffee";
      } else if (cyc < 22.0) {
        // Huddle & chat with teammate!
        target = routine.hSpot;
        faceTarget = routine.hLook;
        mode = "chat";
      } else {
        target = deskSpot;
        mode = "desk";
      }
    }

    const dist = curPos.current.distanceTo(target);
    const isMoving = dist > 0.08;
    if (isMoving) {
      const speed = 1.65;
      const step = Math.min(dist, speed * dt);
      const dir = target.clone().sub(curPos.current).normalize();
      curPos.current.addScaledVector(dir, step);
      const desiredYaw = Math.atan2(dir.x, dir.z);
      let diff = desiredYaw - curYaw.current;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      curYaw.current += diff * Math.min(1, dt * 6);
    } else if (faceTarget) {
      const dx = faceTarget.x - curPos.current.x;
      const dz = faceTarget.z - curPos.current.z;
      const desiredYaw = Math.atan2(dx, dz);
      let diff = desiredYaw - curYaw.current;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      curYaw.current += diff * Math.min(1, dt * 5);
    } else {
      // Face monitors at desk
      const desiredYaw = Math.PI;
      let diff = desiredYaw - curYaw.current;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      curYaw.current += diff * Math.min(1, dt * 5);
    }

    if (rootRef.current) {
      rootRef.current.position.copy(curPos.current);
      rootRef.current.rotation.y = curYaw.current;
    }

    if (bodyRef.current) {
      if (isMoving) {
        bodyRef.current.position.y = Math.abs(Math.sin(t * 9.5 + index)) * 0.065;
      } else if (mode === "chat") {
        bodyRef.current.position.y = Math.sin(t * 4.2 + index) * 0.018;
      } else if (working) {
        bodyRef.current.position.y = Math.sin(t * 3.8 + index) * 0.02;
      } else {
        bodyRef.current.position.y = Math.sin(t * 1.8 + index) * 0.008;
      }
    }

    // Lively arm gestures: swing while walking, sip coffee, gesture while chatting, type at desk!
    if (leftArmRef.current && rightArmRef.current) {
      if (isMoving) {
        const sw = Math.sin(t * 9.5 + index) * 0.55;
        leftArmRef.current.rotation.x = sw;
        rightArmRef.current.rotation.x = -sw;
      } else if (mode === "coffee") {
        const sip = Math.max(0, Math.sin(t * 2.2 + index)) * 0.5;
        rightArmRef.current.rotation.x = -1.05 - sip * 0.4;
        leftArmRef.current.rotation.x = -0.15;
      } else if (mode === "chat") {
        rightArmRef.current.rotation.x = -0.55 + Math.sin(t * 5.2 + index) * 0.35;
        leftArmRef.current.rotation.x = -0.35 + Math.cos(t * 4.4 + index) * 0.25;
      } else {
        // Typing at desk!
        leftArmRef.current.rotation.x = -0.68 + Math.sin(t * 7.5 + index) * 0.09;
        rightArmRef.current.rotation.x = -0.68 + Math.cos(t * 8.1 + index) * 0.09;
      }
    }

    // Show coffee cup when drinking/walking back from espresso bar
    if (cupRef.current) {
      cupRef.current.visible = mode === "coffee" && !isMoving;
    }
    // Animated chatting speech dots when chatting in huddle!
    if (chatRef.current) {
      chatRef.current.visible = mode === "chat" && !isMoving;
      if (chatRef.current.visible) {
        chatRef.current.position.y = 1.32 + Math.sin(t * 4.0 + index) * 0.04;
      }
    }

    if (ringRef.current) {
      const s = selected ? 1.18 + Math.sin(t * 3) * 0.04 : working || waiting || mode === "chat" ? 1.0 + Math.sin(t * 3.5) * 0.08 : 1;
      ringRef.current.scale.set(s, s, 1);
    }
    if (orbitRef.current) {
      orbitRef.current.rotation.z = t * 1.9;
    }
  });

  return (
    <group
      ref={rootRef}
      position={[deskSpot.x, 0, deskSpot.z]}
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
      {/* Subtle architectural floor marker */}
      <mesh ref={ringRef} position={[0, 0.018, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.29, selected ? 0.36 : 0.325, 48]} />
        <meshBasicMaterial color={selected ? "#0F172A" : waiting ? "#C99A45" : working ? "#2F6B8A" : suitColor} transparent opacity={selected ? 0.85 : working || waiting ? 0.72 : 0.3} side={THREE.DoubleSide} />
      </mesh>
      {(working || waiting || agent.is_temporary) && (
        <mesh ref={orbitRef} position={[0, 0.024, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.38, 0.41, 40, 1, 0, Math.PI * 0.65]} />
          <meshBasicMaterial color={waiting ? "#C99A45" : "#2F6B8A"} transparent opacity={0.9} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Classy tailored corporate executive employee */}
      <group ref={bodyRef} scale={1.14}>
        {/* Dark polished leather dress shoes */}
        <mesh position={[-0.075, 0.026, 0.032]} castShadow>
          <boxGeometry args={[0.078, 0.048, 0.125]} />
          <meshStandardMaterial color="#151517" roughness={0.28} metalness={0.25} />
        </mesh>
        <mesh position={[0.075, 0.026, 0.032]} castShadow>
          <boxGeometry args={[0.078, 0.048, 0.125]} />
          <meshStandardMaterial color="#151517" roughness={0.28} metalness={0.25} />
        </mesh>
        {/* Tailored suit trousers */}
        <mesh position={[-0.075, 0.22, 0]} castShadow>
          <cylinderGeometry args={[0.056, 0.045, 0.38, 16]} />
          <meshStandardMaterial color={attire.pants} roughness={0.62} metalness={0.08} />
        </mesh>
        <mesh position={[0.075, 0.22, 0]} castShadow>
          <cylinderGeometry args={[0.056, 0.045, 0.38, 16]} />
          <meshStandardMaterial color={attire.pants} roughness={0.62} metalness={0.08} />
        </mesh>
        {/* Tailored blazer jacket */}
        <mesh position={[0, 0.59, 0]} castShadow>
          <cylinderGeometry args={[0.148, 0.142, 0.42, 28]} />
          <meshStandardMaterial color={suitColor} roughness={0.52} metalness={0.08} />
        </mesh>
        {/* Sculpted shoulders */}
        <mesh position={[0, 0.80, 0]} castShadow>
          <sphereGeometry args={[0.149, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
          <meshStandardMaterial color={suitColor} roughness={0.52} metalness={0.08} />
        </mesh>
        {/* Crisp white dress shirt front & lapel contrast */}
        <mesh position={[0, 0.72, 0.136]}>
          <boxGeometry args={[0.078, 0.19, 0.02]} />
          <meshStandardMaterial color="#F8FAFC" roughness={0.42} />
        </mesh>
        {/* Silk tie / executive scarf accent */}
        <mesh position={[0, 0.695, 0.149]}>
          <boxGeometry args={[0.028, 0.18, 0.012]} />
          <meshStandardMaterial color={agent.kind === "personal" ? "#C99A45" : attire.tie} roughness={0.34} metalness={0.18} />
        </mesh>
        {/* Subtle gold/brass lapel pin */}
        <mesh position={[0.068, 0.76, 0.142]}>
          <sphereGeometry args={[0.012, 10, 10]} />
          <meshStandardMaterial color="#D4AF6A" metalness={0.9} roughness={0.2} />
        </mesh>
        {/* Left arm + white shirt cuff + hand */}
        <group position={[-0.188, 0.70, 0]}>
          <group ref={leftArmRef}>
            <mesh position={[0, -0.09, 0]} castShadow>
              <cylinderGeometry args={[0.043, 0.036, 0.31, 14]} />
              <meshStandardMaterial color={suitColor} roughness={0.52} />
            </mesh>
            <mesh position={[0, -0.25, 0]}>
              <cylinderGeometry args={[0.033, 0.033, 0.032, 12]} />
              <meshStandardMaterial color="#F8FAFC" roughness={0.4} />
            </mesh>
            <mesh position={[0, -0.29, 0]}>
              <sphereGeometry args={[0.032, 12, 12]} />
              <meshStandardMaterial color={attire.skin} roughness={0.48} />
            </mesh>
          </group>
        </group>
        {/* Right arm + cuff + hand + ceramic coffee mug */}
        <group position={[0.188, 0.70, 0]}>
          <group ref={rightArmRef}>
            <mesh position={[0, -0.09, 0]} castShadow>
              <cylinderGeometry args={[0.043, 0.036, 0.31, 14]} />
              <meshStandardMaterial color={suitColor} roughness={0.52} />
            </mesh>
            <mesh position={[0, -0.25, 0]}>
              <cylinderGeometry args={[0.033, 0.033, 0.032, 12]} />
              <meshStandardMaterial color="#F8FAFC" roughness={0.4} />
            </mesh>
            <mesh position={[0, -0.29, 0]}>
              <sphereGeometry args={[0.032, 12, 12]} />
              <meshStandardMaterial color={attire.skin} roughness={0.48} />
            </mesh>
          </group>
          <group ref={cupRef} position={[0, -0.24, 0.16]} visible={false}>
            <mesh castShadow>
              <cylinderGeometry args={[0.036, 0.028, 0.088, 16]} />
              <meshStandardMaterial color="#FAF7F0" roughness={0.25} />
            </mesh>
            <mesh position={[0, 0.043, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.03, 16]} />
              <meshStandardMaterial color="#4A2E1A" />
            </mesh>
          </group>
        </group>
        {/* Neck */}
        <mesh position={[0, 0.90, 0]}>
          <cylinderGeometry args={[0.046, 0.052, 0.075, 14]} />
          <meshStandardMaterial color={attire.skin} roughness={0.46} />
        </mesh>
        {/* Head */}
        <mesh position={[0, 1.03, 0]} castShadow>
          <sphereGeometry args={[0.114, 32, 32]} />
          <meshStandardMaterial color={attire.skin} roughness={0.44} />
        </mesh>
        {/* Styled executive hairstyle */}
        <mesh position={[0, 1.072, -0.015]} castShadow>
          <sphereGeometry args={[0.118, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
          <meshStandardMaterial color={attire.hair} roughness={0.72} />
        </mesh>
        {attire.style === "updo" && (
          <mesh position={[0, 1.03, -0.115]} castShadow>
            <sphereGeometry args={[0.056, 18, 18]} />
            <meshStandardMaterial color={attire.hair} roughness={0.74} />
          </mesh>
        )}
        {attire.style === "side" && (
          <mesh position={[0.02, 1.125, 0.04]} rotation={[0.15, 0, -0.18]} castShadow>
            <boxGeometry args={[0.11, 0.035, 0.09]} />
            <meshStandardMaterial color={attire.hair} roughness={0.7} />
          </mesh>
        )}
      </group>

      {/* Floating animated chat indicator dots */}
      <group ref={chatRef} position={[0, 1.34, 0]} visible={false}>
        <RoundedBox args={[0.38, 0.18, 0.06]} radius={0.07}>
          <meshStandardMaterial color="#0f172a" emissive="#1e3a5f" emissiveIntensity={0.4} />
        </RoundedBox>
        {[-0.1, 0, 0.1].map((dx, di) => (
          <mesh key={di} position={[dx, 0, 0.036]}>
            <sphereGeometry args={[0.028, 10, 10]} />
            <meshStandardMaterial color={di === 1 ? "#f5b942" : "#38bdf8"} emissive={di === 1 ? "#f5b942" : "#38bdf8"} emissiveIntensity={1.2} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function LoungeHuddleTable({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      {/* Fluted travertine pedestal base */}
      <mesh position={[0, 0.34, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.18, 0.24, 0.68, 20]} />
        <meshStandardMaterial color="#dfd8cb" roughness={0.78} />
      </mesh>
      {/* Round warm oak tabletop */}
      <mesh position={[0, 0.7, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.78, 0.78, 0.055, 32]} />
        <meshStandardMaterial color="#c9ab85" roughness={0.52} metalness={0.04} />
      </mesh>
      {/* Brass rim accent */}
      <mesh position={[0, 0.675, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.74, 0.79, 36]} />
        <meshStandardMaterial color="#c8a363" metalness={0.78} roughness={0.28} />
      </mesh>
      {/* Two minimalist espresso cups & blueprint sheet */}
      <mesh position={[0.06, 0.733, 0.04]} rotation={[-Math.PI / 2, 0, 0.3]}>
        <planeGeometry args={[0.42, 0.3]} />
        <meshStandardMaterial color="#f2f6f9" roughness={0.85} />
      </mesh>
      {[-0.28, 0.32].map((cx, i) => (
        <mesh key={i} position={[cx, 0.768, i === 0 ? -0.18 : 0.22]} castShadow>
          <cylinderGeometry args={[0.032, 0.025, 0.075, 14]} />
          <meshStandardMaterial color="#faf7f0" roughness={0.28} />
        </mesh>
      ))}
    </group>
  );
}

function ConferenceRoom({ screenTex }: { screenTex: THREE.CanvasTexture }) {
  return (
    <group position={[3.9, 0, -2.5]}>
      {/* Warm charcoal wool carpet inlay */}
      <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[4.8, 4.1]} />
        <meshStandardMaterial color="#3c4950" roughness={0.96} />
      </mesh>
      {/* Walnut executive conference table */}
      <RoundedBox args={[2.8, 0.065, 1.25]} radius={0.03} position={[0, 0.72, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#6e543e" roughness={0.42} metalness={0.08} />
      </RoundedBox>
      {[-0.95, 0.95].map((tx, i) => (
        <mesh key={i} position={[tx, 0.35, 0]} castShadow>
          <cylinderGeometry args={[0.14, 0.22, 0.7, 16]} />
          <meshStandardMaterial color="#252f35" metalness={0.65} roughness={0.35} />
        </mesh>
      ))}
      <mesh position={[-0.35, 0.758, 0.04]} rotation={[-Math.PI / 2, 0, 0.08]}>
        <planeGeometry args={[0.72, 0.48]} />
        <meshStandardMaterial color="#edf4f8" roughness={0.85} />
      </mesh>
      <mesh position={[0.68, 0.758, -0.1]} rotation={[-Math.PI / 2, 0, -0.22]}>
        <boxGeometry args={[0.28, 0.2, 0.012]} />
        <meshStandardMaterial color="#1f282e" metalness={0.5} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.69, 0]}>
        <boxGeometry args={[2.5, 0.014, 1.0]} />
        <meshStandardMaterial color="#e3be7a" emissive="#f4d493" emissiveIntensity={0.4} />
      </mesh>
      {[-0.85, 0, 0.85].map((cx, i) => (
        <group key={i}>
          <OfficeChair position={[cx, 0, 0.86]} />
          <OfficeChair position={[cx, 0, -0.86]} rotation={Math.PI} />
        </group>
      ))}
      {/* Ultra-slim architectural glass partitions with champagne-bronze framing */}
      <mesh position={[-2.4, 1.42, 0]}>
        <boxGeometry args={[0.025, 2.84, 4.1]} />
        <meshStandardMaterial color="#c6dce4" transparent opacity={0.16} roughness={0.08} metalness={0.15} />
      </mesh>
      <mesh position={[0, 1.42, 2.05]}>
        <boxGeometry args={[4.8, 2.84, 0.025]} />
        <meshStandardMaterial color="#c6dce4" transparent opacity={0.16} roughness={0.08} metalness={0.15} />
      </mesh>
      {[-2.4, 0, 2.4].map((mx, i) => (
        <mesh key={i} position={[mx, 1.42, 2.05]}>
          <boxGeometry args={[0.036, 2.84, 0.04]} />
          <meshStandardMaterial color="#7a6852" metalness={0.72} roughness={0.32} />
        </mesh>
      ))}
      <mesh position={[0, 2.84, 2.05]}>
        <boxGeometry args={[4.84, 0.042, 0.046]} />
        <meshStandardMaterial color="#7a6852" metalness={0.72} roughness={0.32} />
      </mesh>
      <mesh position={[-2.4, 2.84, 0]}>
        <boxGeometry args={[0.046, 0.042, 4.14]} />
        <meshStandardMaterial color="#7a6852" metalness={0.72} roughness={0.32} />
      </mesh>
      {/* Briefing room wall display */}
      <mesh position={[0, 1.75, -1.96]}>
        <boxGeometry args={[2.5, 1.35, 0.05]} />
        <meshStandardMaterial color="#1a242a" metalness={0.5} roughness={0.3} />
      </mesh>
      <mesh position={[0, 1.75, -1.93]}>
        <planeGeometry args={[2.35, 1.22]} />
        <meshStandardMaterial map={screenTex} emissive="#2f6b8a" emissiveIntensity={0.34} roughness={0.22} />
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
      {/* Stepped architectural travertine plinth with brushed brass edge */}
      <RoundedBox args={[14.5, 0.30, 10.7]} radius={0.08} position={[0, -0.16, 0]} receiveShadow>
        <meshStandardMaterial color="#212d35" roughness={0.52} metalness={0.22} />
      </RoundedBox>
      <mesh position={[0, -0.022, 0]}>
        <boxGeometry args={[14.42, 0.025, 10.62]} />
        <meshStandardMaterial color="#c8a363" metalness={0.82} roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[14.0, 10.2]} />
        <meshStandardMaterial map={stoneTex} roughness={0.82} />
      </mesh>
      {/* Warm oak studio floor for workstations */}
      <mesh position={[-2.1, 0.008, 0.6]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[8.9, 7.7]} />
        <meshStandardMaterial map={oakTex} roughness={0.72} />
      </mesh>
      {/* Soft warm sunlight patch cast from the Dubai Marina window */}
      <mesh position={[-4.2, 0.012, 1.35]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[4.4, 5.2]} />
        <meshBasicMaterial color="#fff2cf" transparent opacity={0.18} />
      </mesh>
      <mesh position={[2.36, 0.012, 0.6]}>
        <boxGeometry args={[0.045, 0.01, 7.7]} />
        <meshStandardMaterial color="#c8a363" metalness={0.82} roughness={0.25} />
      </mesh>

      {/* Clean ivory plaster back wall */}
      <mesh position={[0, 1.72, -5.08]} receiveShadow>
        <boxGeometry args={[14.4, 3.44, 0.16]} />
        <meshStandardMaterial color="#f8f6f1" roughness={0.88} />
      </mesh>
      {/* Timber acoustic slat feature wall behind desks */}
      {Array.from({ length: 16 }).map((_, i) => (
        <mesh key={i} position={[-6.5 + i * 0.22, 1.72, -4.97]} castShadow>
          <boxGeometry args={[0.085, 3.32, 0.055]} />
          <meshStandardMaterial color="#bc966a" roughness={0.68} />
        </mesh>
      ))}
      {/* Left wall with panoramic sunlit Dubai Marina window */}
      <mesh position={[-7.08, 1.72, 0]} receiveShadow>
        <boxGeometry args={[0.16, 3.44, 10.4]} />
        <meshStandardMaterial color="#f4f2ec" roughness={0.88} />
      </mesh>
      <mesh position={[-6.97, 1.88, 1.25]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[5.4, 2.25]} />
        <meshStandardMaterial map={skylineTex} emissive="#e5f2f8" emissiveMap={skylineTex} emissiveIntensity={0.62} roughness={0.12} />
      </mesh>
      {[-1.4, 0.38, 2.16, 3.94].map((wz, i) => (
        <mesh key={i} position={[-6.95, 1.88, wz]}>
          <boxGeometry args={[0.04, 2.25, 0.048]} />
          <meshStandardMaterial color="#3c464d" metalness={0.65} roughness={0.32} />
        </mesh>
      ))}
      {/* Brushed dark architectural baseboard */}
      <mesh position={[0, 0.075, -4.99]}>
        <boxGeometry args={[14.0, 0.15, 0.03]} />
        <meshStandardMaterial color="#2a353b" roughness={0.58} />
      </mesh>
      <mesh position={[-6.99, 0.075, 0]}>
        <boxGeometry args={[0.03, 0.15, 10.0]} />
        <meshStandardMaterial color="#2a353b" roughness={0.58} />
      </mesh>

      {/* UNOBSTRUCTED Command KPI Wall Screen shifted cleanly left of glass conference wall! */}
      <mesh position={[-1.05, 1.92, -4.94]}>
        <boxGeometry args={[3.2, 1.56, 0.05]} />
        <meshStandardMaterial color="#1d272d" metalness={0.45} roughness={0.32} />
      </mesh>
      <mesh position={[-1.05, 1.92, -4.905]}>
        <planeGeometry args={[3.04, 1.42]} />
        <meshStandardMaterial map={boardTex} emissive="#2f6b8a" emissiveIntensity={0.3} roughness={0.22} />
      </mesh>

      {/* Conference room */}
      <ConferenceRoom screenTex={confTex} />

      {/* Espresso Coffee Bar + matching round travertine Lounge Huddle Table */}
      <CoffeeBar position={[-1.4, 0, 4.35]} />
      <LoungeHuddleTable position={[1.25, 0, 1.75]} />

      {/* Architectural planters */}
      <ArchitecturalPlanter position={[-6.15, 0, 4.25]} scale={1.15} />
      <ArchitecturalPlanter position={[6.15, 0, 4.25]} scale={1.05} />
      <ArchitecturalPlanter position={[0.95, 0, -4.45]} scale={0.85} />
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
      <color attach="background" args={["#dce4e8"]} />
      <fog attach="fog" args={["#dce4e8", 25, 50]} />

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
        const accent = VIBRANT_SUITS[idx % VIBRANT_SUITS.length];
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
            </group>
            <AgentFigure
              agent={agent}
              homePos={pos}
              index={idx}
              selected={selectedId === agent.id}
              onSelect={onSelect}
              onHover={onHover}
            />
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
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [hoveredAgent, setHoveredAgent] = useState<OfficeAgent | null>(null);
  const workingCount = agents.filter((a) => a.state === "processing").length;
  const waitingCount = agents.filter((a) => a.state === "waiting_approval").length;
  const hudAgent = hoveredAgent || agents.find((a) => a.id === selectedId) || null;

  return (
    <div className="relative h-full w-full select-none">
      <Canvas
        shadows
        dpr={[1.5, 2]}
        camera={{ position: PRESETS.overview.pos, fov: 34 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.06 }}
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
