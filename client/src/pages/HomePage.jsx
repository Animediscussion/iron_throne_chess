import {
  Anchor,
  Badge,
  Button,
  Container,
  Group,
  Stack,
  Text,
  Title,
} from "@mantine/core";

import { Link } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

const HomePage = () => {
  const { user } = useAuth();

  return (
    <main className="home-page">
      <Container size="lg">
        <header className="home-header">
          <Group gap="xs">
            <Text className="brand-mark">♜</Text>
            <Text className="brand-name">IRON THRONE</Text>
          </Group>

          <Group>
            {user ? (
              <Button component={Link} to="/play" color="yellow">
                Enter the War Room
              </Button>
            ) : (
              <>
                <Button
                  component={Link}
                  to="/login"
                  variant="subtle"
                  color="gray"
                >
                  Login
                </Button>

                <Button component={Link} to="/register" color="yellow">
                  Join the Realm
                </Button>
              </>
            )}
          </Group>
        </header>

        <section className="hero-section">
          <Stack align="center" gap="lg">
            <Badge color="yellow" variant="outline" size="lg">
              THE BATTLE FOR THE THRONE BEGINS
            </Badge>

            <Title order={1} className="hero-title" ta="center">
              Every Move
              <br />
              <span>Claims a Kingdom.</span>
            </Title>

            <Text className="hero-description" ta="center" maw={600}>
              Enter a realm of strategy, honor, and conquest. Challenge your
              rivals in a medieval chess battlefield where every decision can
              change the fate of the realm.
            </Text>

            <Group justify="center" mt="md">
              {user ? (
                <Button component={Link} to="/play" size="lg" color="yellow">
                  Enter the War Room
                </Button>
              ) : (
                <>
                  <Button
                    component={Link}
                    to="/register"
                    size="lg"
                    color="yellow"
                  >
                    Begin Your Journey
                  </Button>

                  <Button
                    component={Link}
                    to="/login"
                    size="lg"
                    variant="outline"
                    color="gray"
                  >
                    Already a Player?
                  </Button>
                </>
              )}
            </Group>
          </Stack>
        </section>

        <footer className="home-footer">
          <Text size="xs" c="dimmed">
            STRATEGY • HONOR • VICTORY
          </Text>
        </footer>
      </Container>
    </main>
  );
};

export default HomePage;
