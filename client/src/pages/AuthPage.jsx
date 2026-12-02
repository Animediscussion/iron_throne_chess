import { useState } from "react";

import {
  Alert,
  Anchor,
  Button,
  Container,
  Divider,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";

import { Link, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

const AuthPage = ({ mode }) => {
  const isRegister = mode === "register";

  const navigate = useNavigate();
  const location = useLocation();

  const { login, register } = useAuth();

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();

    setError("");

    if (isRegister && password !== confirmPassword) {
      setError("Your passwords do not match.");
      return;
    }

    if (isRegister && !/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      setError(
        "Username must be 3–20 characters using letters, numbers, or underscores.",
      );
      return;
    }

    setSubmitting(true);

    try {
      if (isRegister) {
        await register({
          username,
          email,
          password,
        });
      } else {
        await login({
          email,
          password,
        });
      }

      const destination = location.state?.from?.pathname || "/play";

      navigate(destination, { replace: true });
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Something went wrong. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-page">
      <Container size={420}>
        <Stack align="center" mb="lg">
          <Anchor component={Link} to="/" className="auth-brand">
            ♜ IRON THRONE
          </Anchor>

          <Text size="xs" c="dimmed" ta="center">
            A REALM WHERE EVERY MOVE MATTERS
          </Text>
        </Stack>

        <Paper className="auth-card" radius="lg" p="xl" withBorder>
          <Stack gap="md">
            <div>
              <Title order={2} ta="center">
                {isRegister ? "Join the Realm" : "Welcome Back"}
              </Title>

              <Text size="sm" c="dimmed" ta="center" mt="xs">
                {isRegister
                  ? "Create your account and prepare for battle."
                  : "Your kingdom awaits your return."}
              </Text>
            </div>

            <Divider color="dark.4" />

            {error && (
              <Alert color="red" title="Authentication failed">
                {error}
              </Alert>
            )}

            <form onSubmit={handleSubmit}>
              <Stack gap="md">
                {isRegister && (
                  <TextInput
                    label="Username"
                    placeholder="nightwatch_player"
                    value={username}
                    onChange={(event) => setUsername(event.currentTarget.value)}
                    minLength={3}
                    maxLength={20}
                    autoComplete="username"
                    required
                  />
                )}

                <TextInput
                  label="Email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.currentTarget.value)}
                  autoComplete="email"
                  required
                />

                <PasswordInput
                  label="Password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.currentTarget.value)}
                  minLength={8}
                  maxLength={72}
                  autoComplete={
                    isRegister ? "new-password" : "current-password"
                  }
                  required
                />

                {isRegister && (
                  <PasswordInput
                    label="Confirm password"
                    placeholder="Enter your password again"
                    value={confirmPassword}
                    onChange={(event) =>
                      setConfirmPassword(event.currentTarget.value)
                    }
                    minLength={8}
                    maxLength={72}
                    autoComplete="new-password"
                    required
                  />
                )}

                <Button
                  type="submit"
                  fullWidth
                  color="yellow"
                  size="md"
                  loading={submitting}
                  mt="sm"
                >
                  {isRegister ? "Create Account" : "Enter the Realm"}
                </Button>
              </Stack>
            </form>

            <Divider color="dark.4" label="OR" />

            <Text size="sm" ta="center" c="dimmed">
              {isRegister ? "Already have an account?" : "New to the realm?"}{" "}
              <Anchor
                component={Link}
                to={isRegister ? "/login" : "/register"}
                c="yellow"
              >
                {isRegister ? "Login" : "Register"}
              </Anchor>
            </Text>
          </Stack>
        </Paper>

        <Text size="xs" c="dimmed" ta="center" mt="lg">
          Return to the{" "}
          <Anchor component={Link} to="/" c="yellow">
            main hall
          </Anchor>
        </Text>
      </Container>
    </main>
  );
};

export default AuthPage;
