import { StrictMode, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";

// Each renderer is its own chunk, so /three never downloads React Three Fiber.
const ThreeMarket = lazy(() => import("./routes/ThreeMarket"));
const R3FMarket = lazy(() => import("./routes/R3FMarket"));

const loading = <div style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", background: "#e9f3ea", color: "#1f9d3a", font: "800 20px system-ui" }}>🛒 Stocking the shelves…</div>;

const router = createBrowserRouter(
  [
    { path: "/", element: <Navigate to="/three" replace /> },
    { path: "/three", element: <Suspense fallback={loading}><ThreeMarket /></Suspense> },
    { path: "/r3f", element: <Suspense fallback={loading}><R3FMarket /></Suspense> },
    { path: "*", element: <Navigate to="/three" replace /> },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, "") || "/" },
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
