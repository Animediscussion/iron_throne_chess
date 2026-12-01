import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Center, Loader } from "@mantine/core";

import { useAuth } from "../context/AuthContext";

const RouteLoading = () => (
  <Center mih="100vh">
    <Loader color="yellow" />
  </Center>
);

// Only authenticated users can enter protected pages.
export const ProtectedRoute = () => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <RouteLoading />;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
};

// Logged-in users should not see login/register again.
export const PublicOnlyRoute = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return <RouteLoading />;
  }

  if (user) {
    return <Navigate to="/play" replace />;
  }

  return <Outlet />;
};
