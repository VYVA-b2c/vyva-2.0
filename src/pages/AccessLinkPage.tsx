import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { setToken } from "@/lib/auth";
import { queryClient } from "@/lib/queryClient";

export default function AccessLinkPage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { refreshCurrentUser } = useAuth();
  const [message, setMessage] = useState("Estamos preparando su acceso seguro a VYVA...");
  const consumePromiseRef = useRef<{ token: string; promise: Promise<string> } | null>(null);

  useEffect(() => {
    let active = true;

    async function consumeLink(): Promise<string> {
      if (!token) {
        throw new Error("Este enlace no es válido.");
      }

      const res = await fetch("/api/auth/access-link/consume", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "No se ha podido abrir este enlace.");
      }
      if (typeof data.token !== "string" || !data.token) {
        throw new Error("No se ha podido abrir este enlace.");
      }

      setToken(data.token);
      queryClient.clear();
      await refreshCurrentUser();
      return typeof data.destination === "string" && data.destination.startsWith("/")
        ? data.destination
        : "/onboarding";
    }

    // React StrictMode replays effects in development. Reuse the same request
    // so a one-use access link is never consumed twice by the page itself.
    if (!consumePromiseRef.current || consumePromiseRef.current.token !== token) {
      consumePromiseRef.current = { token, promise: consumeLink() };
    }
    consumePromiseRef.current.promise
      .then((destination) => {
        if (active) navigate(destination, { replace: true });
      })
      .catch((err) => {
        if (active) {
          setMessage(err instanceof Error ? err.message : "No se ha podido abrir este enlace.");
        }
      });

    return () => {
      active = false;
    };
  }, [navigate, refreshCurrentUser, token]);

  return (
    <main className="min-h-screen bg-[#f7f2eb] flex items-center justify-center px-6">
      <section className="w-full max-w-md rounded-[2rem] bg-white p-8 shadow-xl text-center border border-[#eadfd5]">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl bg-purple-100 text-3xl font-black text-purple-700">
          V
        </div>
        <h1 className="font-serif text-3xl text-[#2f2135]">Enlace seguro VYVA</h1>
        <p className="mt-4 text-lg leading-relaxed text-[#7d6b65]">{message}</p>
      </section>
    </main>
  );
}
