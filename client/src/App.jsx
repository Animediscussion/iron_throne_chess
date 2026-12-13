import { MantineProvider, createTheme } from "@mantine/core";

import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { AuthProvider } from "./context/AuthContext";

import { ProtectedRoute, PublicOnlyRoute } from "./components/RouteGuards";

import HomePage from "./pages/HomePage";
import AuthPage from "./pages/AuthPage";
import PlayPage from "./pages/PlayPage";
import GamePage from "./pages/GamePage";
import OnlineGamePage from "./pages/OnlineGamePage";

const theme = createTheme({
  primaryColor: "yellow",
  fontFamily: "Georgia, serif",
  headings: {
    fontFamily: "Georgia, serif",
  },
});

const App = () => {
  return (
    <MantineProvider theme={theme} defaultColorScheme="dark">
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<HomePage />} />

            <Route element={<PublicOnlyRoute />}>
              <Route path="/login" element={<AuthPage mode="login" />} />

              <Route path="/register" element={<AuthPage mode="register" />} />
            </Route>

            <Route element={<ProtectedRoute />}>
              <Route path="/play" element={<PlayPage />} />
              <Route path="/game" element={<GamePage />} />
              <Route path="/online-game" element={<OnlineGamePage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </MantineProvider>
  );
};

export default App;
