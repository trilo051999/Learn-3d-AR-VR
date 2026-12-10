/**
 * VR Market HUD, shared by both renderers.
 *
 * The 3D side (store, cart, game rules, WebXR input) lives in MarketEngine. The two
 * routes differ only in who owns the WebGLRenderer and the frame loop:
 *   /three: a plain THREE.WebGLRenderer + renderer.setAnimationLoop
 *   /r3f:   a React Three Fiber <Canvas> + useFrame
 * Everything on screen around the canvas (list, cart buttons, start screen, receipt)
 * is this file, driven through the MarketUI interface.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { create } from "zustand";
import { CATALOG, type ProductKey } from "./builders";
import { SECTIONS, type MarketEngine, type ListEntry, type MarketUI, type ResultsData, type ToastKind } from "./engine";
import "./vr-market.css";

// ---------------------------------------------------------------------------
// HUD state (low-frequency). Timer and tooltip position go straight to the DOM.
// ---------------------------------------------------------------------------
interface HudState {
  ready: boolean;
  list: ListEntry[];
  locKey: ProductKey | null;
  budget: number;
  itemCount: string;
  total: string;
  over: boolean;
  toast: { msg: string; kind: ToastKind; show: boolean; id: number };
  autoBadge: string | null;
  autoOn: boolean;
  results: ResultsData | null;
  start: boolean;
  fade: boolean;
  xr: boolean;
  listOpen: boolean;
  tip: { title: string; sub: string } | null;
  set: (p: Partial<HudState>) => void;
}
type HudData = Omit<HudState, "set">;
const INITIAL: HudData = {
  ready: false,
  list: [],
  locKey: null,
  budget: 30,
  itemCount: "0/6",
  total: "$0.00",
  over: false,
  toast: { msg: "", kind: "", show: false, id: 0 },
  autoBadge: null,
  autoOn: false,
  results: null,
  start: true,
  fade: false,
  xr: false,
  listOpen: true,
  tip: null,
};
export const useHud = create<HudState>((set) => ({ ...INITIAL, set: (p) => set(p) }));

let engine: MarketEngine | null = null;

/** Called by a renderer route once its engine exists. */
export function attachEngine(e: MarketEngine) {
  engine = e;
  useHud.getState().set({ ready: true });
  (window as unknown as { __market?: unknown }).__market = e.debug;
}

/**
 * Called by a renderer route on unmount. Only clears the HUD if `e` is still the
 * current engine: R3F tears its canvas down asynchronously, so its cleanup can run
 * after the next route has already attached a new engine.
 */
export function detachEngine(e: MarketEngine) {
  if (engine !== e) return;
  engine = null;
  useHud.getState().set({ ready: false });
  (window as unknown as { __market?: unknown }).__market = undefined;
}

/** DOM nodes updated directly every frame (timer text, tooltip position, cursor). */
const dom: { timer: HTMLDivElement | null; tip: HTMLDivElement | null; root: HTMLDivElement | null } = { timer: null, tip: null, root: null };

export function makeUi(): MarketUI {
  const set = useHud.getState().set;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  return {
    list: (list, locKey, budget, itemCount, total, over) => set({ list, locKey, budget, itemCount, total, over }),
    toast: (msg, kind) => {
      set({ toast: { msg, kind, show: true, id: Date.now() } });
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => set({ toast: { ...useHud.getState().toast, show: false } }), 2200);
    },
    autoBadge: (text) => set({ autoBadge: text }),
    autoOn: (on) => set({ autoOn: on }),
    results: (results) => set({ results }),
    start: (visible) => set({ start: visible }),
    fade: (on) => set({ fade: on }),
    xr: (on) => set({ xr: on }),
    toggleList: () => set({ listOpen: !useHud.getState().listOpen }),
    timer: (text, low) => {
      const el = dom.timer;
      if (!el) return;
      el.textContent = text;
      el.classList.toggle("low", low);
    },
    tip: (tip) => set({ tip }),
    tipPos: (x, y) => {
      const el = dom.tip;
      if (!el) return;
      el.style.left = x + "px";
      el.style.top = y + "px";
    },
    cursor: (c) => {
      const cvs = dom.root?.querySelector("canvas");
      if (cvs) cvs.style.cursor = c;
    },
  };
}

// ---------------------------------------------------------------------------
// HUD pieces
// ---------------------------------------------------------------------------
function ListPanel() {
  const { list, locKey, budget, listOpen } = useHud();
  return (
    <div id="listPanel" className={`hud${listOpen ? "" : " closed"}`}>
      <h2>SHOPPING LIST</h2>
      <ol id="listItems">
        {list.map((l, i) => (
          <li key={i} className={`${l.done ? "done " : ""}${locKey === l.key ? "loc" : ""}`} onClick={() => engine?.locate(l.key)}>
            <span>
              {i + 1}- {CATALOG[l.key].name}
            </span>
            <span>{CATALOG[l.key].icon}</span>
          </li>
        ))}
      </ol>
      <div className="meta">People: 1</div>
      <div className="money">
        Money limit: $<span id="budget">{budget.toFixed(2)}</span>
      </div>
      <div className="tl">TIME LIMIT: 3 MIN.</div>
      <div className="hint">tap an item to show where it is</div>
    </div>
  );
}

function CartHud() {
  const { itemCount, total, over, autoOn } = useHud();
  const toggleList = () => useHud.getState().set({ listOpen: !useHud.getState().listOpen });
  return (
    <div id="cartHud" className="hud">
      <div className="stat items">
        Items: <b id="itemCount">{itemCount}</b>
      </div>
      <div className="rbtn yellow" id="btnList" title="Shopping list (L)" onClick={toggleList}>
        📋
      </div>
      <div className="rbtn green" id="btnUndo" title="Put back last item (Z)" onClick={() => engine?.undoLast()}>
        ↩️
      </div>
      <div className={`rbtn purple${autoOn ? " on" : ""}`} id="btnAuto" title="Autopilot (P)" onClick={() => engine?.toggleAuto()}>
        🤖
      </div>
      <div className="rbtn blue" id="btnCheck" title="Go to checkout (C)" onClick={() => engine?.goCheckout()}>
        ✔️
      </div>
      <div className="stat total">
        Total: <b id="total" className={over ? "over" : ""}>
          {total}
        </b>
      </div>
    </div>
  );
}

function Dpad() {
  const press = (k: string, v: boolean) => engine?.setDpad(k, v);
  return (
    <div id="dpad" className="hud">
      {(
        [
          ["up", "▲"],
          ["left", "◀"],
          ["down", "▼"],
          ["right", "▶"],
        ] as const
      ).map(([k, label]) => (
        <div
          key={k}
          className={k}
          onPointerDown={(e) => {
            e.preventDefault();
            press(k, true);
          }}
          onPointerUp={() => press(k, false)}
          onPointerLeave={() => press(k, false)}
          onPointerCancel={() => press(k, false)}
        >
          {label}
        </div>
      ))}
    </div>
  );
}

function StartScreen() {
  const start = useHud((s) => s.start);
  return (
    <div id="start" className={`screen${start ? "" : " hidden"}`}>
      <div className="card">
        <h1>
          VR <span>MARKET</span>
        </h1>
        <div className="sub">WebXR supermarket · desktop · VR · AR</div>
        <p>
          Push your cart through the store, grab everything on your <b>shopping list</b>, stay under the <b>money limit</b> and reach the{" "}
          <b>checkout</b> before the timer runs out.
        </p>
        <div className="keys">
          <b>W / S · ↑ / ↓</b>
          <span>Push / pull the cart</span>
          <b>A / D · ← / →</b>
          <span>Turn the cart</span>
          <b>Drag mouse</b>
          <span>Look around</span>
          <b>Click product</b>
          <span>Grab it (get within reach)</span>
          <b>Blue buttons</b>
          <span>Teleport to a section</span>
          <b>🤖 / P</b>
          <span>Autopilot shops the list for you</span>
          <b>🥽 VR</b>
          <span>Left stick push/turn · right stick snap-turn · trigger grab / press cart buttons · A/X autopilot · B/Y checkout · grip undo</span>
          <b>📱 AR</b>
          <span>The store is placed life-size in your room (walls and floor hidden)</span>
        </div>
        <div className="btns">
          <button className="btn" id="btnStart" onClick={() => engine?.begin(false)}>
            🛒 Start shopping
          </button>
          <button className="btn alt" id="btnDemo" onClick={() => engine?.begin(true)}>
            🤖 Watch autopilot demo
          </button>
        </div>
      </div>
    </div>
  );
}

function Results() {
  const r = useHud((s) => s.results);
  return (
    <div id="results" className={`screen${r ? "" : " hidden"}`}>
      {r && (
        <div className="card" id="resultsCard">
          <h1 style={{ fontSize: 36 }}>{r.title}</h1>
          <div className="stars">
            {"⭐".repeat(r.stars)}
            {"☆".repeat(3 - r.stars)}
          </div>
          <div className="sub">
            List items found: <b>{`${r.found}/${r.listLen}`}</b> · Time left: <b>{r.timeLeft}</b>
          </div>
          <div className="receipt">
            <div className="row" style={{ justifyContent: "center", fontWeight: 800 }}>
              VR MARKET — RECEIPT
            </div>
            {r.rows.length ? (
              r.rows.map((row, i) => (
                <div key={i} className={`row${row.miss ? " miss" : ""}`}>
                  <span>{row.label}</span>
                  <span>{row.amount}</span>
                </div>
              ))
            ) : (
              <div className="row">
                <span>(no items)</span>
              </div>
            )}
            <div className="row tot">
              <span>TOTAL</span>
              <span>{r.total}</span>
            </div>
            <div className={`row${r.within ? "" : " miss"}`}>
              <span>Money limit</span>
              <span>
                {r.budget} {r.within ? "✓" : "✗ over"}
              </span>
            </div>
          </div>
          <div className="btns">
            <button className="btn" id="again" onClick={() => engine?.resetGame(false)}>
              🔁 Shop again
            </button>
            <button className="btn alt" id="againDemo" onClick={() => engine?.resetGame(true)}>
              🤖 Autopilot run
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** VR (and optionally AR) entry buttons; the R3F route offers VR only. */
function XRButtons({ ar }: { ar: boolean }) {
  const ready = useHud((s) => s.ready);
  const [modes, setModes] = useState<{ vr: boolean; ar: boolean }>({ vr: false, ar: false });
  useEffect(() => {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr || !window.isSecureContext) return;
    Promise.all([xr.isSessionSupported("immersive-vr").catch(() => false), ar ? xr.isSessionSupported("immersive-ar").catch(() => false) : Promise.resolve(false)]).then(([vr, arOk]) =>
      setModes({ vr, ar: arOk }),
    );
  }, [ar]);
  // Only once the store is built, so an early tap is never lost.
  if (!ready || (!modes.vr && !modes.ar)) return null;
  return (
    <div id="xrButtons">
      {modes.ar && <button onClick={() => engine?.enterXR("immersive-ar")}>AR</button>}
      {modes.vr && <button onClick={() => engine?.enterXR("immersive-vr")}>VR</button>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export type RendererMode = "three" | "r3f";

/** Pill in the top bar that switches between the two renderer routes. */
function RendererSwitch({ mode }: { mode: RendererMode }) {
  return (
    <nav className="pill rswitch" id="rswitch" aria-label="Renderer">
      <Link to="/three" className={mode === "three" ? "on" : ""} aria-current={mode === "three" ? "page" : undefined}>
        Three.js
      </Link>
      <Link to="/r3f" className={mode === "r3f" ? "on" : ""} aria-current={mode === "r3f" ? "page" : undefined}>
        <span className="long">React Three Fiber</span>
        <span className="short">R3F</span>
      </Link>
    </nav>
  );
}

/** HUD around a renderer. `children` is the renderer's canvas host. */
export function MarketShell({ mode, children }: { mode: RendererMode; children: ReactNode }) {
  // Each route starts from a fresh HUD (no leftover list, receipt or toast).
  useState(() => useHud.setState({ ...INITIAL }));
  const { ready, toast, autoBadge, fade, xr, tip } = useHud();

  return (
    <div ref={(el) => void (dom.root = el)} className={`vrm${xr ? " xr" : ""}`}>
      {!ready && <div id="loading">🛒 Stocking the shelves…</div>}
      <RendererSwitch mode={mode} />

      <div id="topbar" className="hud">
        <div className="pill" id="brand">
          🛒 VR MARKET
        </div>
        <div className="pill" id="timer" ref={(el) => void (dom.timer = el)}>
          ⏱ 3:00
        </div>
        <div className={`pill${autoBadge ? "" : " hidden"}`} id="autoBadge">
          {autoBadge}
        </div>
      </div>

      <ListPanel />

      <div id="teleMenu" className="hud">
        {SECTIONS.map((sec) => (
          <div key={sec.name} className="tbtn" onClick={() => engine?.teleport(sec)}>
            {sec.icon}
            <span>{sec.name}</span>
          </div>
        ))}
      </div>

      <CartHud />

      <div id="tip" className="hud" ref={(el) => void (dom.tip = el)} style={{ opacity: tip ? 1 : 0 }}>
        {tip && (
          <>
            {tip.title}
            <small>{tip.sub}</small>
          </>
        )}
      </div>
      <div id="toast" className={`hud${toast.show ? " show" : ""}${toast.kind ? " " + toast.kind : ""}`}>
        {toast.msg}
      </div>
      <div id="help" className="hud">
        W/S or ↑/↓ push the cart · A/D turn · drag to look around · click a product to put it in your cart
      </div>
      <div id="xrHint" className="hud">
        {mode === "three" ? "🥽 VR / AR buttons ↘" : "🥽 VR button ↘"}
      </div>
      <Dpad />
      <div id="fade" style={{ opacity: fade ? 1 : 0 }} />

      <StartScreen />
      <Results />
      <XRButtons ar={mode === "three"} />

      <div className="stage">{children}</div>
    </div>
  );
}

