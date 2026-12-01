import { createContext, useContext, useEffect, useState } from "react";

import api from "../lib/api";

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Restore an existing session when the application starts.
  useEffect(() => {
    let cancelled = false;

    const restoreSession = async () => {
      const token = sessionStorage.getItem("itc_token");

      if (!token) {
        setLoading(false);
        return;
      }

      try {
        const response = await api.get("/auth/me");

        if (!cancelled) {
          setUser(response.data.user);
        }
      } catch (error) {
        sessionStorage.removeItem("itc_token");

        if (!cancelled) {
          setUser(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    restoreSession();

    return () => {
      cancelled = true;
    };
  }, []);

  // Register a new account.
  const register = async (userData) => {
    const response = await api.post("/auth/register", userData);

    const { token, user: registeredUser } = response.data;

    sessionStorage.setItem("itc_token", token);
    setUser(registeredUser);

    return registeredUser;
  };

  // Log in.
  const login = async (credentials) => {
    const response = await api.post("/auth/login", credentials);

    const { token, user: loggedInUser } = response.data;

    sessionStorage.setItem("itc_token", token);
    setUser(loggedInUser);

    return loggedInUser;
  };

  // Log out.
  const logout = () => {
    sessionStorage.removeItem("itc_token");
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        register,
        login,
        logout,
        isAuthenticated: Boolean(user),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
};
