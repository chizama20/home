import { FcGoogle } from "react-icons/fc";

import { Button } from "@/components/ui/button";

interface GoogleButtonProps {
  onClick: () => void;
  disabled?: boolean;
}

export const GoogleButton = ({ onClick, disabled }: GoogleButtonProps) => (
  <Button
    type="button"
    variant="outline"
    size="lg"
    className="relative h-11 w-full"
    disabled={disabled}
    onClick={onClick}
  >
    <FcGoogle aria-hidden="true" className="absolute left-3 size-5" />
    Continue with Google
  </Button>
);
