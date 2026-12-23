"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, OrbitControls, RoundedBox } from "@react-three/drei";
import * as THREE from "three";

export type TimelineEvent = {
  id: string;
  event_type: string;
  occurred_at: string;
  summary?: string | null;
  discipline?: string | null;
  branch_key?: string | null;
  causal_predecessor_id?: string | null;
  approval_status?: string | null;
  actor_agent_id?: string | null;
  actor_user_id?: string | null;
};

type LaneKey = "documents" | "commercial" | "site" | "approvals" | "agents" | "governance";

const LANES: { key: LaneKey; label: string; color: string; z: number }[] = [
  { key: "documents", label: "Documents", color: "#2f6b8a", z: -3.75 },
  { key: "commercial", label: "Commercial", color: "#5d7344", z: -2.25 },
  { key: "site", label: "Site Records", color: "#4e7a6d", z: -0.75 },
  { key: "approvals", label: "Approvals", color: "#c88a3b", z: 0.75 },
  { key: "agents", label: "AI Agents", color: "#5a638a", z: 2.25 },
  { key: "governance", label: "Governance", color: "#556168", z: 3.75 },
];

const LANE_MAP = new Map(LANES.map((l) => [l.key, l]));

function laneForEvent(e: TimelineEvent): LaneKey {
  const t = `${e.event_type} ${e.discipline || ""} ${e.branch_key || ""}`.toLowerCase();
  if (t.includes("approval") || t.includes("decision")) return "approvals";
  if (t.includes("document") || t.includes("drawing") || t.includes("brain")) return "documents";
  if (t.includes("boq") || t.includes("variation") || t.includes("payment") || t.includes("ipc") || t.includes("commercial")) return "commercial";
  if (t.includes("wir") || t.includes("mir") || t.includes("claim") || t.includes("site") || t.includes("eot")) return "site";
  if (t.includes("agent") || t.includes("task")) return "agents";
  return "governance";
}

function heightForEvent(e: TimelineEvent): number {
  const t = e.event_type.toLowerCase();
  if (t.includes("approved") || t.includes("certified") || t.includes("implemented")) return 1.55;
  if (t.includes("approval") || t.includes("variation") || t.includes("claim") || t.includes("payment")) return 1.2;
  if (t.includes("uploaded") || t.includes("processed") || t.includes("drawing")) return 0.92;
  if (t.includes("failed") || t.includes("rejected")) return 1.35;
  return 0.68;
}

type PlacedNode = TimelineEvent & {
  lane: LaneKey;
  color: string;
  x: number;
  y: number;
  z: number;
  parentId: string | null;
  timeLabel: string;
};

type CameraPreset = "iso" | "side" | "top";

function layoutTimeline(events: TimelineEvent[]) {
  const sorted = [...events].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const byId = new Map(sorted.map((e) => [e.id, e]));
  const spanX = Math.max(9.5, Math.min(18, sorted.length * 0.52));
  const halfX = spanX / 2;

  const times = sorted.map((e) => new Date(e.occurred_at).getTime());
  const minT = times.length ? Math.min(...times) : 0;
  const maxT = times.length ? Math.max(...times) : 1;
  const rangeT = maxT - minT;

  const lastInLane = new Map<LaneKey, string>();
  const nodes: PlacedNode[] = [];
  const edges: { from: string; to: string; crossLane: boolean }[] = [];

  sorted.forEach((e, idx) => {
    const lane = laneForEvent(e);
    const meta = LANE_MAP.get(lane)!;

    // Blend chronological order and real timestamp so bursts never stack invisibly
    const orderFrac = sorted.length === 1 ? 0.5 : idx / (sorted.length - 1);
    const timeFrac = rangeT > 0 ? (times[idx] - minT) / rangeT : orderFrac;
    const frac = 0.68 * orderFrac + 0.32 * timeFrac;
    const x = -halfX + frac * spanX;
    const y = heightForEvent(e);
    const z = meta.z;

    let parentId: string | null = null;
    let crossLane = false;
    if (e.causal_predecessor_id && byId.has(e.causal_predecessor_id)) {
      parentId = e.causal_predecessor_id;
      crossLane = laneForEvent(byId.get(parentId)!) !== lane;
    } else if (lastInLane.has(lane)) {
      parentId = lastInLane.get(lane)!;
    } else if (idx > 0) {
      parentId = sorted[idx - 1].id;
      crossLane = true;
    }

    if (parentId) {
      edges.push({ from: parentId, to: e.id, crossLane });
    }
    lastInLane.set(lane, e.id);

    const d = new Date(e.occurred_at);
    nodes.push({
      ...e,
      lane,
      color: e.event_type.includes("failed") || e.event_type.includes("rejected") ? "#b24c38" : meta.color,
      x,
      y,
      z,
      parentId,
      timeLabel: d.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    });
  });

  // Build crisp deduplicated axis ticks (show time if same day repeats)
  const rawTicks: { x: number; dateStr: string; timeStr: string }[] = [];
  const tickCount = Math.min(6, Math.max(2, sorted.length));
  for (let i = 0; i < tickCount; i++) {
    const f = tickCount === 1 ? 0.5 : i / (tickCount - 1);
    const sample = nodes[Math.min(nodes.length - 1, Math.round(f * (nodes.length - 1)))];
    if (!sample) continue;
    const d = new Date(sample.occurred_at);
    rawTicks.push({
      x: -halfX + f * spanX,
      dateStr: d.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      timeStr: d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }),
    });
  }
  const seenDates = new Set<string>();
  const ticks: { x: number; label: string }[] = [];
  for (const t of rawTicks) {
    if (!seenDates.has(t.dateStr)) {
      seenDates.add(t.dateStr);
      ticks.push({ x: t.x, label: t.dateStr });
    }
  }
  if (ticks.length < 2 && rawTicks.length >= 2) {
    ticks.length = 0;
    ticks.push({ x: rawTicks[0].x, label: `${rawTicks[0].dateStr} ${rawTicks[0].timeStr}` });
    const last = rawTicks[rawTicks.length - 1];
    ticks.push({ x: last.x, label: `${last.dateStr} ${last.timeStr}` });
  }

  return { nodes, edges, spanX, ticks };
}

function CausalTube({
  from,
  to,
  highlighted,
  crossLane,
}: {
  from: PlacedNode;
  to: PlacedNode;
  highlighted: boolean;
  crossLane: boolean;
}) {
  const pulseRef = useRef<THREE.Mesh>(null);
  const { curve, geom } = useMemo(() => {
    const p0 = new THREE.Vector3(from.x, from.y, from.z);
    const p3 = new THREE.Vector3(to.x, to.y, to.z);
    const midX = (p0.x + p3.x) / 2;
    const arch = crossLane ? 0.62 : 0.26;
    const p1 = new THREE.Vector3(midX, Math.max(p0.y, p3.y) + arch * 0.48, p0.z);
    const p2 = new THREE.Vector3(midX, Math.max(p0.y, p3.y) + arch * 0.48, p3.z);
    const c = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
    const g = new THREE.TubeGeometry(c, 26, highlighted ? 0.036 : crossLane ? 0.017 : 0.022, 8, false);
    return { curve: c, geom: g };
  }, [from.x, from.y, from.z, to.x, to.y, to.z, highlighted, crossLane]);

  useEffect(() => () => geom.dispose(), [geom]);

  useFrame((state) => {
    if (!pulseRef.current || (!highlighted && !crossLane)) return;
    const t = (state.clock.getElapsedTime() * (highlighted ? 0.52 : 0.22) + (from.x + 10) * 0.09) % 1;
    const pt = curve.getPoint(t);
    pulseRef.current.position.copy(pt);
  });

  return (
    <group>
      <mesh geometry={geom}>
        <meshStandardMaterial
          color={highlighted ? "#1e2a31" : crossLane ? "#8aa2ad" : from.color}
          emissive={highlighted ? from.color : "#000000"}
          emissiveIntensity={highlighted ? 0.45 : 0}
          transparent
          opacity={highlighted ? 0.96 : crossLane ? 0.48 : 0.78}
          roughness={0.32}
          metalness={0.28}
        />
      </mesh>
      {(highlighted || crossLane) && (
        <mesh ref={pulseRef}>
          <sphereGeometry args={[highlighted ? 0.068 : 0.038, 12, 12]} />
          <meshStandardMaterial color={highlighted ? "#4da2c9" : from.color} emissive={highlighted ? "#4da2c9" : from.color} emissiveIntensity={highlighted ? 1.8 : 0.9} />
        </mesh>
      )}
    </group>
  );
}

function MilestoneMarker({
  node,
  selected,
  onSelect,
}: {
  node: PlacedNode;
  selected: boolean;
  onSelect: (n: PlacedNode) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const headRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (headRef.current) {
      const target = selected ? 1.28 : hovered ? 1.15 : 1;
      headRef.current.scale.lerp(new THREE.Vector3(target, target, target), 0.16);
    }
    if (haloRef.current) {
      const s = 1 + Math.sin(state.clock.elapsedTime * 3.2) * 0.1;
      haloRef.current.scale.set(s, s, 1);
    }
  });

  return (
    <group position={[node.x, 0, node.z]}>
      {/* Base anchor pad on rail */}
      <mesh position={[0, 0.028, 0]} receiveShadow>
        <cylinderGeometry args={[0.14, 0.17, 0.04, 24]} />
        <meshStandardMaterial color={selected ? "#1e2a31" : "#cfd5d6"} metalness={0.55} roughness={0.35} />
      </mesh>
      {/* Brushed steel vertical stem */}
      <mesh position={[0, node.y / 2, 0]} castShadow>
        <cylinderGeometry args={[0.022, 0.022, node.y, 12]} />
        <meshStandardMaterial color={selected ? "#1e2a31" : "#7b888c"} metalness={0.65} roughness={0.3} />
      </mesh>
      {/* Selection pulse ring on floor */}
      {selected && (
        <mesh ref={haloRef} position={[0, 0.032, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.22, 0.28, 36]} />
          <meshBasicMaterial color={node.color} transparent opacity={0.85} side={THREE.DoubleSide} />
        </mesh>
      )}
      {/* Milestone disc/beacon head */}
      <group
        ref={headRef}
        position={[0, node.y, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(node);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = "auto";
        }}
      >
        {node.lane === "agents" ? (
          <mesh castShadow>
            <octahedronGeometry args={[0.2, 0]} />
            <meshStandardMaterial
              color={node.color}
              emissive={node.color}
              emissiveIntensity={selected ? 0.9 : hovered ? 0.55 : 0.28}
              roughness={0.2}
              metalness={0.45}
            />
          </mesh>
        ) : node.lane === "approvals" ? (
          <mesh castShadow rotation={[0, Math.PI / 4, 0]}>
            <boxGeometry args={[0.24, 0.24, 0.24]} />
            <meshStandardMaterial
              color={node.color}
              emissive={node.color}
              emissiveIntensity={selected ? 0.85 : hovered ? 0.5 : 0.22}
              roughness={0.24}
              metalness={0.4}
            />
          </mesh>
        ) : (
          <>
            <mesh castShadow>
              <cylinderGeometry args={[0.19, 0.19, 0.09, 28]} />
              <meshStandardMaterial color="#f5f6f4" metalness={0.5} roughness={0.26} />
            </mesh>
            <mesh position={[0, 0.015, 0]}>
              <cylinderGeometry args={[0.15, 0.15, 0.1, 28]} />
              <meshStandardMaterial
                color={node.color}
                emissive={node.color}
                emissiveIntensity={selected ? 0.65 : hovered ? 0.4 : 0.18}
                roughness={0.28}
                metalness={0.22}
              />
            </mesh>
          </>
        )}
      </group>
    </group>
  );
}

function makeLabelTexture(text: string, bg: string, fg: string, dotColor?: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, c.width, c.height);
  const padX = 24;
  ctx.fillStyle = bg;
  ctx.strokeStyle = "rgba(30,42,49,0.16)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(12, 16, c.width - 24, c.height - 32, 18);
  ctx.fill();
  ctx.stroke();
  let textX = padX + 18;
  if (dotColor) {
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(padX + 26, c.height / 2, 12, 0, Math.PI * 2);
    ctx.fill();
    textX = padX + 54;
  }
  ctx.fillStyle = fg;
  ctx.font = "bold 30px sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(text.slice(0, 24), textX, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function LaneLabel({ position, text, color }: { position: [number, number, number]; text: string; color: string }) {
  const tex = useMemo(() => makeLabelTexture(text.toUpperCase(), "rgba(255,255,255,0.96)", "#2c373c", color), [text, color]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <sprite position={position} scale={[2.35, 0.44, 1]}>
      <spriteMaterial map={tex} transparent depthTest={false} />
    </sprite>
  );
}

function TickLabel({ position, text }: { position: [number, number, number]; text: string }) {
  const tex = useMemo(() => makeLabelTexture(text, "rgba(30,42,49,0.9)", "#ffffff"), [text]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <sprite position={position} scale={[1.65, 0.34, 1]}>
      <spriteMaterial map={tex} transparent depthTest={false} />
    </sprite>
  );
}

function CameraRig({
  preset,
  spanX,
  controlsRef,
}: {
  preset: CameraPreset | null;
  spanX: number;
  controlsRef: React.RefObject<any>;
}) {
  const { camera } = useThree();
  const goalPos = useRef<THREE.Vector3 | null>(null);
  const goalTarget = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    if (!preset) return;
    const dist = Math.max(20.5, spanX * 1.32);
    if (preset === "iso") {
      goalPos.current = new THREE.Vector3(-dist * 0.12, dist * 0.64, dist * 1.12);
      goalTarget.current = new THREE.Vector3(0, 0.35, 0);
    } else if (preset === "side") {
      goalPos.current = new THREE.Vector3(0, 3.0, dist * 1.1);
      goalTarget.current = new THREE.Vector3(0, 0.8, 0);
    } else {
      goalPos.current = new THREE.Vector3(0.01, dist * 1.3, 1.5);
      goalTarget.current = new THREE.Vector3(0, 0, 0);
    }
  }, [preset, spanX]);

  useFrame(() => {
    if (!goalPos.current || !goalTarget.current || !controlsRef.current) return;
    camera.position.lerp(goalPos.current, 0.08);
    controlsRef.current.target.lerp(goalTarget.current, 0.08);
    controlsRef.current.update();
    if (camera.position.distanceTo(goalPos.current) < 0.08) {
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

export default function TimelineTreeScene({
  events,
  selectedId,
  onSelect,
}: {
  events: TimelineEvent[];
  selectedId: string | null;
  onSelect: (e: TimelineEvent) => void;
}) {
  const [preset, setPreset] = useState<CameraPreset | null>("iso");
  const [autoOrbit, setAutoOrbit] = useState(false);
  const controlsRef = useRef<any>(null);

  const { nodes, edges, spanX, ticks } = useMemo(() => layoutTimeline(events), [events]);
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const boardW = spanX + 5.6;
  const dist = Math.max(20.5, spanX * 1.32);

  return (
    <div className="relative h-full w-full select-none">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [-dist * 0.12, dist * 0.64, dist * 1.12], fov: 38 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.04 }}
      >
        <color attach="background" args={["#e5ebed"]} />
        <fog attach="fog" args={["#e5ebed", dist * 2.1, dist * 4.2]} />

        <ambientLight intensity={0.62} />
        <hemisphereLight args={["#f7fbff", "#c5d0d2", 0.58]} />
        <directionalLight position={[10, 18, 12]} intensity={2.25} castShadow shadow-mapSize={[2048, 2048]} color="#fff8ec" />
        <directionalLight position={[-12, 8, -8]} intensity={0.65} color="#b9dceb" />

        {/* Frosted glass architectural plinth board with dark bronze rim & warm LED edge */}
        <RoundedBox args={[boardW, 0.24, 9.8]} radius={0.1} position={[0, -0.12, 0]} receiveShadow>
          <meshStandardMaterial color="#f2f4f3" roughness={0.28} metalness={0.18} />
        </RoundedBox>
        <mesh position={[0, -0.26, 0]}>
          <boxGeometry args={[boardW + 0.22, 0.07, 10.02]} />
          <meshStandardMaterial color="#212d33" roughness={0.42} metalness={0.55} />
        </mesh>
        <mesh position={[0, -0.21, 0]}>
          <boxGeometry args={[boardW + 0.24, 0.018, 10.04]} />
          <meshStandardMaterial color="#c8a363" emissive="#e3be7a" emissiveIntensity={0.42} metalness={0.8} roughness={0.25} />
        </mesh>

        {/* Swimlane rails & labels */}
        {LANES.map((lane) => (
          <group key={lane.key} position={[0, 0, lane.z]}>
            <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[boardW - 0.8, 1.1]} />
              <meshStandardMaterial color="#eaece8" roughness={0.94} />
            </mesh>
            <mesh position={[0, 0.014, 0]}>
              <boxGeometry args={[spanX + 0.6, 0.014, 0.045]} />
              <meshStandardMaterial color={lane.color} transparent opacity={0.55} roughness={0.4} />
            </mesh>
            <LaneLabel position={[-boardW / 2 + 1.35, 0.28, 0]} text={lane.label} color={lane.color} />
          </group>
        ))}

        {/* Chronological grid ticks along front edge */}
        {ticks.map((t, i) => (
          <group key={i} position={[t.x, 0, 0]}>
            <mesh position={[0, 0.009, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[0.02, 8.8]} />
              <meshBasicMaterial color="#cdd3d2" transparent opacity={0.55} />
            </mesh>
            <TickLabel position={[0, 0.22, 4.95]} text={t.label} />
          </group>
        ))}

        {/* Causal Bezier tubes */}
        {edges.map((edge) => {
          const from = nodeMap.get(edge.from);
          const to = nodeMap.get(edge.to);
          if (!from || !to) return null;
          const highlighted = selectedId === edge.from || selectedId === edge.to;
          return <CausalTube key={`${edge.from}-${edge.to}`} from={from} to={to} highlighted={highlighted} crossLane={edge.crossLane} />;
        })}

        {/* Event milestone markers */}
        {nodes.map((node) => (
          <MilestoneMarker key={node.id} node={node} selected={selectedId === node.id} onSelect={(n) => onSelect(n)} />
        ))}

        <ContactShadows position={[0, 0.002, 0]} opacity={0.28} scale={boardW + 4} blur={2.4} far={3} color="#263136" />
        <OrbitControls
          ref={controlsRef}
          makeDefault
          enableDamping
          dampingFactor={0.07}
          autoRotate={autoOrbit}
          autoRotateSpeed={0.35}
          minDistance={5}
          maxDistance={dist * 2.8}
          maxPolarAngle={1.45}
        />
        <CameraRig preset={preset} spanX={spanX} controlsRef={controlsRef} />
      </Canvas>

      {/* Top-left shape legend */}
      <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-3 rounded-lg border border-white/60 bg-white/80 px-3 py-1.5 text-[10px] font-medium text-[#3b474c] shadow-sm backdrop-blur-md">
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rotate-45 bg-[#5a638a]" /> AI Agent</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 bg-[#c88a3b]" /> Approval</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-[#2f6b8a]" /> Record</span>
      </div>

      {/* Bottom-center view controls */}
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/60 bg-white/85 p-1 shadow-sm backdrop-blur-md">
        {(
          [
            ["iso", "Isometric"],
            ["side", "Side Timeline"],
            ["top", "Top Map"],
          ] as [CameraPreset, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setPreset(k)}
            className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
              preset === k ? "bg-[#1e2a31] text-white" : "text-[#4a5552] hover:bg-[#e8ecea]"
            }`}
          >
            {label}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-[#d6dad6]" />
        <button
          type="button"
          onClick={() => setAutoOrbit((v) => !v)}
          className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
            autoOrbit ? "bg-[#2f6b8a] text-white" : "text-[#4a5552] hover:bg-[#e8ecea]"
          }`}
        >
          {autoOrbit ? "Orbit On" : "Orbit"}
        </button>
      </div>
    </div>
  );
}
