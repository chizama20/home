import { useEffect, useState } from "react";

import { AuthLinkButton } from "./auth-link-button";

// A code was just sent when this mounts, so the wait starts right away.
const COOLDOWN_SECONDS = 60;

const formatWait = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

interface ResendCodeButtonProps {
  // Resolves true when a new code was sent (restarts the wait).
  onResend: () => Promise<boolean>;
  disabled?: boolean;
}

export const ResendCodeButton = ({ onResend, disabled }: ResendCodeButtonProps) => {
  const [remaining, setRemaining] = useState(COOLDOWN_SECONDS);
  const [round, setRound] = useState(0);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const endsAt = Date.now() + COOLDOWN_SECONDS * 1000;
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [round]);

  const onClick = () => {
    setSending(true);
    onResend()
      .then((sent) => {
        if (!sent) return;
        setRemaining(COOLDOWN_SECONDS);
        setRound((value) => value + 1);
      })
      .finally(() => setSending(false));
  };

  return (
    <p className="text-xs text-muted-foreground">
      Didn&apos;t get it?{" "}
      {remaining > 0 ? (
        // Not a live region: a countdown read every second is noise.
        <span>You can send a new code in {formatWait(remaining)}.</span>
      ) : (
        <AuthLinkButton onClick={onClick} disabled={disabled || sending}>
          {sending ? "Sending…" : "Send a new code"}
        </AuthLinkButton>
      )}
    </p>
  );
};
