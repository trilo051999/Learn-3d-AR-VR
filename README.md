# VR Market (frontend only)

A WebXR supermarket lesson for Meta Quest, Pico, desktop and phones. There is no backend: it builds to static files.

It's built with plain **Three.js** (`WebGLRenderer` + `renderer.setAnimationLoop`). React is used only for the on-screen HUD (list, buttons, start screen, receipt), not for 3D. Old `/three` and `/r3f` links redirect to `/`.

### What's in it

- **Shopper's body:** realistic hands (the WebXR hand model, with every finger joint posed in code) on arms attached at the shoulders, with elbows placed by a two-bone arm solver. The hand can never be further from the shoulder than a real arm reaches.
- **Hand grab:** when you pick a product, the cart rolls closer if needed. The shopper steps out beside the cart, leaning in or crouching for low bins. The right hand reaches and closes its fingers around the product (fruit from above, shelf items side-on), carries it into the cart and returns to the handle. The view turns toward the product during the grab. In VR your own controllers or hands do the grabbing, so this animation is used on desktop and phones only.
- **People:** shoppers and cashiers are Mixamo characters (Soldier, Michelle) with walk and idle animations. Michelle reuses the Soldier's animations through a world-space retarget. See `public/models/people/LICENSE.md`.
- **Rendering** (`src/market/postfx.ts`): soft room reflections, ambient occlusion (N8AO), light bloom, neutral tone mapping, SMAA and a vignette. Post-processing turns off automatically inside a headset.

### VR extras

| Feature | How it works |
| --- | --- |
| **Seated mode** | About 1.5 s after entering VR, if your head is below 1.3 m (sitting, or a child), the view is raised to standing eye level (1.6 m). **📏** on the cart recalibrates: sit or stand, then press it. |
| **Finger presses** | Every button on the cart can be pressed with a fingertip (hand tracking) or the tip of a controller. Pinch and trigger still work with the pointer. |
| **Exit VR** | **🚪** on the cart ends the VR session. The app offers VR only (no AR). |
| **Push the cart with your hands** | Close your hand on the handle. Push forward with both hands to walk (1.35 m/s) or one hand to walk slowly (0.55 m/s). Pull back to stop: gently to slow down, sharply to stop at once. Let your hands come back, then pull back again and the cart rolls backward; push forward to go forward again. Move your hands left or right to steer. Green rings show where you're holding. These values are a prototype: tune `WALK`, `SLOW`, the dead zones and the turn gains in `src/market/vr-plus.ts` after testing on a headset. |
| **Grab by hand** | Pinch (or pull the trigger) right at a product to take it in your hand. Let go over the cart to buy it. Let go anywhere else and it falls with gravity, bounces and rolls to a stop. A few seconds later it's cleared, and the shelf restocks. You can also pick items back up off the floor. |
| **Bumping into shoppers** | Running into someone stops the cart and opens a subtitle with 2–3 replies. In VR, choose one by pointing or with a finger press; on desktop, click it or press 1–3. Asking where an item is shows you the way. The shopper's line is also read aloud with the browser's built-in voice (M mutes it). |

Not covered yet: dropped products only collide with the floor (not shelves or the cart), and the hand-pushed cart has only been tested in the Quest emulator.

### Frame rate (motion comfort)

A VR app has to keep up with the headset's display. Quest headsets run at 72, 80, 90 or 120 Hz; 60 Hz isn't offered, and dropped frames are what cause motion sickness. So:

- **In VR** the app requests **72 Hz** and keeps each frame cheap. The static store is merged into one mesh per material (`src/market/optimize.ts`), and shelf products are drawn instanced (one draw per product part). Together that takes about 1,170 separate draws down to about 430. Products don't cast shadows, the shadow map is 1024 px and refreshed every other frame, and there's no post-processing. If frames still run long for over a second, shadows refresh less often, then switch off.
- **On desktop and phones** (`src/market/quality.ts`), if frames run longer than 1/55 s for 1.5 s, quality steps down until it holds 60 fps: lower pixel ratio, cheaper ambient occlusion, then no ambient occlusion, then no post-processing.
- Add **`?fps`** to the URL for a small frame-rate readout. It shows the quality level on desktop and the headset frame rate in VR.

### Test VR without a headset (Meta's IWER emulator)

Add `?emulator` to the URL, e.g. http://localhost:5173/?emulator, or click **🧪 test in emulator** next to the VR hint. This loads Meta's Immersive Web Emulation Runtime with its DevUI and emulates a **Quest 3**. Use `?emulator=questpro` or `?emulator=quest2` for other headsets. Click **VR**, then:

| Input | Keys / mouse |
| --- | --- |
| Left stick (push / turn the cart) | W A S D |
| Right stick (snap turn) | Arrow keys |
| Right trigger (grab / press cart buttons) | Left mouse button |
| Right grip (undo) | Right mouse button |
| A (autopilot) / B (checkout) | Enter / Right Shift |
| Left trigger / grip, X / Y | Q / E, X / Z |
| Switch controllers ↔ tracked hands, move the headset | DevUI panel on screen |

Without `?emulator` the emulator is never downloaded and real headsets use their own WebXR. It's a development tool, but it's safe to leave in a deployed build. The emulated device is also available in the browser console as `__xrDevice`.

### Code

```
src/
  main.tsx               single route; loads the emulator with ?emulator
  emulator.ts            Meta IWER + DevUI (on demand)
  routes/ThreeMarket.tsx Three.js renderer, frame loop, resize
  market/engine.ts       game + WebXR input (controllers, hands, locomotion)
  market/builders.ts     the store: shelves, fridges, 31 products, cart, people
  market/hands.ts        arms, hands and the grab-to-cart animation
  market/people.ts       animated character models for shoppers/cashiers
  market/vr-plus.ts      VR extras: hand-pushed cart, drop physics, bump dialogue
  market/postfx.ts       reflections + post-processing
  market/hud.tsx         HUD around the canvas (list, cart buttons, start, receipt)
  market/vr-market.css
public/xr-profiles/      self-hosted Quest / Pico controller and hand models
public/models/people/    optimized Mixamo characters (see LICENSE.md there)
```

## Run locally

Needs Node 20.19 or newer.

```bash
npm install
npm run dev        # http://localhost:5173  (add ?emulator to test VR)
npm run build      # production files in dist/
npm run preview    # serve dist/ at http://localhost:4173
```

## Run with Docker

```bash
docker compose up --build -d                    # http://localhost:8080
docker compose --profile https up --build -d    # also https://localhost:8443
```

The image is Nginx, running unprivileged with a read-only filesystem. It applies:

- SPA routing
- a strict Content-Security-Policy
- `Permissions-Policy: xr-spatial-tracking=(self)`
- long-lived caching for hashed assets

## Open it on a Quest or Pico headset

WebXR only works over **HTTPS** (or `localhost`). There are two ways to reach it from a headset.

**Option 1: on your network**

1. Find your computer's LAN IP, for example `192.168.1.20`.
2. Start the HTTPS proxy:
   ```bash
   SITES="https://192.168.1.20:8443" docker compose --profile https up --build -d
   ```
3. In the headset browser, open `https://192.168.1.20:8443/`.
4. Accept the certificate warning. The certificate is a local, self-signed one.
5. Tap **VR** or **AR**.

**Option 2: Quest over USB**

1. Connect the Quest by USB.
2. Run `adb reverse tcp:8080 tcp:8080`.
3. In the headset, open `http://localhost:8080`. `localhost` counts as secure, so no certificate is needed.

### Controls in the headset

| Control                     | Action                                    |
| --------------------------- | ----------------------------------------- |
| Left stick                  | Push and turn the cart                    |
| Right stick                 | Snap-turn                                 |
| Trigger                     | Grab a product, or press the cart buttons |
| A / X                       | Autopilot                                 |
| B / Y                       | Checkout                                  |
| Grip                        | Undo                                      |
| Look at an item and pinch   | Hand tracking                             |

## Deploy to any static host

Run `npm run build` and upload `dist/`. The host must:

- serve over HTTPS
- rewrite unknown paths to `/index.html` (so old `/three` and `/r3f` links still work)

Examples:

- **Netlify:** add a `_redirects` file with `/* /index.html 200`.
- **Vercel:** add a rewrite of `/(.*)` to `/index.html`.
- **S3 + CloudFront:** set a custom error response of 403/404 → `/index.html` with status 200.

To host under a sub-path, build with `BASE_PATH=/vr-market/ npm run build`.
