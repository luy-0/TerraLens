import { createBrowserRouter } from "react-router-dom";

import { LandingPage } from "@/routes/landing-page";
import { ManagePage } from "@/routes/manage-page";
import { NotFoundPage } from "@/routes/not-found-page";
import { PlayerRoomPage } from "@/routes/player-room-page";
import { RouteErrorPage } from "@/routes/route-error-page";

export const router = createBrowserRouter([
  { path: "/", element: <LandingPage />, errorElement: <RouteErrorPage /> },
  {
    path: "/join/:code",
    element: <PlayerRoomPage />,
    errorElement: <RouteErrorPage />,
  },
  {
    path: "/room/:code",
    element: <PlayerRoomPage />,
    errorElement: <RouteErrorPage />,
  },
  {
    path: "/manage/:code",
    element: <ManagePage />,
    errorElement: <RouteErrorPage />,
  },
  {
    path: "*",
    element: <NotFoundPage />,
    errorElement: <RouteErrorPage />,
  },
]);
