import { StrictMode, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { installEmulatorIfRequested } from "./emulator";

const ThreeMarket = lazy(() => import("./routes/ThreeMarket"));

const loading = <div style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", background: "#e9f3ea", color: "#1f9d3a", font: "800 20px system-ui" }}>🛒 Stocking the shelves…</div>;

const router = createBrowserRouter(
  [
    { path: "/", element: <Suspense fallback={loading}><ThreeMarket /></Suspense> },
    // Old links from when there were two renderers.
    { path: "*", element: <Navigate to={{ pathname: "/", search: location.search }} replace /> },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, "") || "/" },
);

// With ?emulator in the URL, install Meta's headset emulator before the app checks for WebXR.
await installEmulatorIfRequested();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
