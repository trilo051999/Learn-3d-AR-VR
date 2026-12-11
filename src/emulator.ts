/**
 * Meta's Immersive Web Emulation Runtime (IWER) + its DevUI, for testing VR in a
 * desktop browser without a headset.
 *
 * Off by default. Add ?emulator to the URL to turn it on:
 *   ?emulator            Meta Quest 3
 *   ?emulator=quest3     Meta Quest 3
 *   ?emulator=questpro   Meta Quest Pro
 *   ?emulator=quest2     Meta Quest 2
 *
 * It replaces the browser's WebXR with an emulated headset (forceInstall), so the
 * VR button appears even where WebXR isn't available. The DevUI panel lets you move
 * the headset, controllers and tracked hands, press buttons and pinch. Both
 * packages are loaded on demand, so the normal app never downloads them, and real
 * headsets are never affected unless the URL asks for it.
 */
export const emulatorRequested = () => new URLSearchParams(location.search).has("emulator");

export async function installEmulatorIfRequested() {
  const q = new URLSearchParams(location.search);
  if (!q.has("emulator")) return;
  try {
    const iwer = await import("iwer");
    const configs = { quest3: iwer.metaQuest3, questpro: iwer.metaQuestPro, quest2: iwer.metaQuest2 };
    const which = (q.get("emulator") || "quest3").toLowerCase() as keyof typeof configs;
    const device = new iwer.XRDevice(configs[which] ?? iwer.metaQuest3);
    device.installRuntime({ forceInstall: true });
    const { DevUI } = await import("@iwer/devui");
    // Register the panel with the emulated headset: IWER attaches it (header bar,
    // controller/hand panels, Play mode) and drives its input layer during each VR session.
    device.installDevUI(DevUI);
    (window as unknown as { __xrDevice?: unknown }).__xrDevice = device; // handy in the console
    console.info(`[VR Market] Meta headset emulator on (${configs[which] ? which : "quest3"}). Remove ?emulator from the URL to turn it off.`);
  } catch (e) {
    console.warn("[VR Market] could not start the headset emulator:", e);
  }
}
