"use client";

import type { User } from "@supabase/supabase-js";
import {
  ArrowLeft,
  Robot as Bot,
  Check,
  Eye,
  EyeSlash as EyeOff,
  Info,
  SignIn as LogIn,
  SignOut as LogOut,
  ArrowClockwise as RefreshCw,
  FloppyDisk as Save,
  ShieldCheck,
  UserCircle as UserRound,
  X,
} from "@phosphor-icons/react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { LetheMark } from "@/components/lethe-mark";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type AuthMode = "signin" | "signup" | "forgot";

function callbackUrl(next: string) {
  const url = new URL("/auth/callback", window.location.origin);
  url.searchParams.set("next", next);
  return url.toString();
}

function authErrorFromUrl() {
  if (typeof window === "undefined") return null;
  const message = new URL(window.location.href).searchParams.get("authError");
  return message ? "That sign-in link is invalid or has expired. Please try again." : null;
}

export function AuthGate({
  configured,
  onPreview,
}: {
  configured: boolean;
  onPreview: () => void;
}) {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setError(authErrorFromUrl()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const changeMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setPassword("");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Account storage is not configured for this build.");
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError("Enter your email address.");
      return;
    }
    if (mode === "signup" && name.trim().length < 2) {
      setError("Enter the name you want Lethe to use.");
      return;
    }
    if (mode !== "forgot" && password.length < 8) {
      setError("Use at least 8 characters for your password.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "signup") {
        const displayName = name.trim();
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { display_name: displayName, name: displayName },
            emailRedirectTo: callbackUrl("/?verified=1"),
          },
        });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setNotice("Check your inbox to confirm your email, then return to Lethe.");
          setPassword("");
        }
      } else if (mode === "forgot") {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(
          cleanEmail,
          { redirectTo: callbackUrl("/?reset=1") },
        );
        if (resetError) throw resetError;
        setNotice("If an account exists for that email, a reset link is on its way.");
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) throw signInError;
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Authentication failed.";
      setError(message === "Invalid login credentials" ? "Email or password is incorrect." : message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-brand"><LetheMark /><strong>Lethe</strong><small>ΛΗΘΗ</small></div>
        <div className="auth-copy">
          <span>A private journal for becoming</span>
          <h1 id="auth-title">Leave the day here.</h1>
          <p>Keep what matters. Loosen what no longer needs to lead.</p>
        </div>

        {!configured ? (
          <div className="auth-unavailable">
            <Info size={19} />
            <div><strong>This local copy needs Supabase</strong><p>Run <code>npm run setup</code>, add your project URL and publishable key, then restart Lethe.</p></div>
          </div>
        ) : (
          <>
            {mode !== "forgot" ? (
              <div className="auth-tabs" role="tablist" aria-label="Account action">
                <button aria-selected={mode === "signin"} onClick={() => changeMode("signin")} role="tab" type="button">Sign in</button>
                <button aria-selected={mode === "signup"} onClick={() => changeMode("signup")} role="tab" type="button">Create account</button>
              </div>
            ) : (
              <button className="auth-back" onClick={() => changeMode("signin")} type="button"><ArrowLeft size={15} /> Back to sign in</button>
            )}

            <form className="auth-form" onSubmit={submit}>
              {mode === "signup" && (
                <label><span>Your name</span><input autoComplete="name" maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="What should Lethe call you?" value={name} /></label>
              )}
              <label><span>Email</span><input autoComplete="email" inputMode="email" onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" type="email" value={email} /></label>
              {mode !== "forgot" && (
                <label>
                  <span>Password</span>
                  <div className="password-field">
                    <input autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} onChange={(event) => setPassword(event.target.value)} placeholder={mode === "signup" ? "At least 8 characters" : "Your password"} type={showPassword ? "text" : "password"} value={password} />
                    <button aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((current) => !current)} type="button">{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                  </div>
                </label>
              )}

              {error && <div className="auth-feedback auth-feedback--error" role="alert"><Info size={16} /><span>{error}</span></div>}
              {notice && <div className="auth-feedback auth-feedback--success" role="status"><Check size={16} /><span>{notice}</span></div>}

              <button className="auth-submit" disabled={busy} type="submit">
                {busy ? <RefreshCw className="spin" size={18} /> : mode === "signup" ? <UserRound size={18} /> : <LogIn size={18} />}
                {mode === "signup" ? "Create my account" : mode === "forgot" ? "Send reset link" : "Sign in"}
              </button>
              {mode === "signin" && <button className="auth-link" onClick={() => changeMode("forgot")} type="button">Forgot your password?</button>}
            </form>
          </>
        )}

        <div className="auth-divider"><span>or</span></div>
        <button className="preview-button" onClick={onPreview} type="button">Open a sample journal</button>
        <p className="auth-privacy"><ShieldCheck size={14} /> Your journal and connections stay private to this account.</p>
      </section>
    </main>
  );
}

export function AccountDialog({
  open,
  user,
  displayName,
  memoryCount,
  aiLabel,
  aiConnected,
  busy,
  onClose,
  onSaveName,
  onOpenAi,
  onSignOut,
}: {
  open: boolean;
  user: User;
  displayName: string;
  memoryCount: number;
  aiLabel: string;
  aiConnected: boolean;
  busy: boolean;
  onClose: () => void;
  onSaveName: (name: string) => Promise<void>;
  onOpenAi: () => void;
  onSignOut: () => Promise<void>;
}) {
  const [name, setName] = useState(displayName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setName(displayName), 0);
    return () => window.clearTimeout(timer);
  }, [displayName, open]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose, open]);

  const initial = useMemo(
    () => (displayName || user.email || "L").trim().charAt(0).toUpperCase(),
    [displayName, user.email],
  );

  if (!open) return null;
  return (
    <div className="modal-layer" onMouseDown={onClose} role="presentation">
      <section aria-label="Your Lethe account" aria-modal="true" className="modal-card account-card" onMouseDown={(event) => event.stopPropagation()} role="dialog">
        <div className="modal-card__header">
          <div><span>Your account</span><h2>Profile & connections</h2></div>
          <button aria-label="Close account" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>

        <div className="account-identity">
          <span className="account-avatar account-avatar--large">{initial}</span>
          <div><strong>{displayName || "Lethe journaler"}</strong><p>{user.email}</p></div>
        </div>

        <label className="app-field"><span>Display name</span><input autoComplete="name" maxLength={80} onChange={(event) => setName(event.target.value)} value={name} /></label>
        {error && <div className="auth-feedback auth-feedback--error" role="alert"><Info size={16} /><span>{error}</span></div>}
        <button className="account-save" disabled={saving || name.trim() === displayName.trim()} onClick={async () => {
          if (name.trim().length < 2) {
            setError("Use at least 2 characters for your name.");
            return;
          }
          setSaving(true);
          setError(null);
          try { await onSaveName(name.trim()); } catch (caught) { setError(caught instanceof Error ? caught.message : "Name could not be saved."); } finally { setSaving(false); }
        }} type="button">{saving ? <RefreshCw className="spin" size={16} /> : <Save size={16} />} Save name</button>

        <div className="account-stats"><div><span>Chosen patterns</span><strong>{memoryCount}</strong></div><div><span>AI connection</span><strong>{aiConnected ? "Connected" : "Not connected"}</strong><small>{aiLabel}</small></div></div>

        <button className="account-connection" onClick={onOpenAi} type="button"><span><Bot size={19} /></span><div><strong>ChatGPT connection</strong><small>{aiConnected ? "This connection belongs only to this Lethe account." : "Connect an eligible subscription on this device."}</small></div><span>Manage</span></button>

        <div className="account-footer">
          <p><ShieldCheck size={14} /> Signing out does not disconnect ChatGPT. Its credential remains in the local companion, isolated to this account.</p>
          <button disabled={busy} onClick={() => void onSignOut()} type="button">{busy ? <RefreshCw className="spin" size={16} /> : <LogOut size={16} />} Sign out</button>
        </div>
      </section>
    </div>
  );
}

export function PasswordResetDialog({
  open,
  onComplete,
}: {
  open: boolean;
  onComplete: () => void;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;
  return (
    <div className="modal-layer" role="presentation">
      <section aria-labelledby="reset-title" aria-modal="true" className="modal-card reset-card" role="dialog">
        <div className="modal-card__header"><div><span>Account recovery</span><h2 id="reset-title">Choose a new password</h2></div></div>
        <p className="modal-intro">Use at least 8 characters. This changes only your Lethe account password.</p>
        <label className="app-field"><span>New password</span><input autoComplete="new-password" minLength={8} onChange={(event) => setPassword(event.target.value)} type="password" value={password} /></label>
        <label className="app-field"><span>Confirm password</span><input autoComplete="new-password" minLength={8} onChange={(event) => setConfirm(event.target.value)} type="password" value={confirm} /></label>
        {error && <div className="auth-feedback auth-feedback--error" role="alert"><Info size={16} /><span>{error}</span></div>}
        <div className="modal-actions"><button className="primary-action" disabled={busy || password.length < 8 || password !== confirm} onClick={async () => {
          const supabase = getSupabaseBrowserClient();
          if (!supabase) return;
          setBusy(true);
          setError(null);
          const { error: updateError } = await supabase.auth.updateUser({ password });
          setBusy(false);
          if (updateError) setError(updateError.message);
          else onComplete();
        }} type="button">{busy ? <RefreshCw className="spin" size={17} /> : <Check size={17} />} Update password</button></div>
      </section>
    </div>
  );
}
