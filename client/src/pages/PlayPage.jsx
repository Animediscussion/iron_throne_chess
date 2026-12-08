import {
  Button,
  Container,
  Group,
  Paper,
  Stack,
  Text,
  Title,
} from "@mantine/core";

import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

const PlayPage = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/", { replace: true });
  };

  return (
    <main className="auth-page">
      <Container size="md" w="100%">
        <Paper className="auth-card" radius="lg" p="xl" withBorder>
          <Stack gap="lg">
            <Group justify="between">
              <Text className="brand-name">♜ IRON THRONE</Text>

              <Button variant="subtle" color="gray" onClick={handleLogout}>
                Logout
              </Button>
            </Group>

            <div>
              <Text c="yellow" size="xs" fw={700}>
                THE WAR ROOM
              </Text>

              <Title order={1} mt="xs">
                Welcome, {user?.username}
              </Title>

              <Text c="dimmed" mt="sm">
                Your account is ready. The battlefield is the next step in your
                journey.
              </Text>
            </div>

            <Paper p="lg" radius="md" className="war-room-panel">
              <Title order={3}>The Chessboard Awaits</Title>

              <Text c="dimmed" mt="xs">
                Chess rules, game rooms, and live multiplayer battles will be
                built next.
              </Text>
            </Paper>

            <Group>
              <Button component={Link} to="/" variant="outline" color="yellow">
                Return to Main Hall
              </Button>
              <Button component={Link} to="/game" color="yellow">
                Start a Chess Game
              </Button>
            </Group>
          </Stack>
        </Paper>
      </Container>
    </main>
  );
};

export default PlayPage;
