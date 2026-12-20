"use client";

import { useRef, useState } from "react";
import { PlusIcon } from "lucide-react";

import { MAIN_CONTENT_ID } from "@/components/shell/shell-frame";
import { Button } from "@/components/ui/button";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { useCurrentHome } from "./current-home-provider";
import { HomeDialog } from "./home-dialog";

// Dash's empty-state action for an admin whose org has no homes yet. Renders
// nothing for staff. The button shows only once homes have loaded and there
// are none; the dialog and live region stay mounted, because homes.list
// gains the new home (and hides the button) before the save resolves. After
// a save, focus moves to the page and the new home is announced.
export const AddFirstHomeAction = () => {
  const { role } = useCurrentOrg();
  const { homes } = useCurrentHome();
  const [open, setOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const savedRef = useRef(false);

  if (role !== "admin") return null;

  const showButton = homes !== undefined && homes.length === 0;

  return (
    <>
      {showButton && (
        <Button
          size="lg"
          className="h-11"
          onClick={() => {
            savedRef.current = false;
            setOpen(true);
          }}
        >
          <PlusIcon aria-hidden="true" />
          Add your first home
        </Button>
      )}
      <HomeDialog
        open={open}
        onOpenChange={setOpen}
        onSaved={(name) => {
          savedRef.current = true;
          setAnnouncement(`${name} added.`);
        }}
        finalFocus={() =>
          savedRef.current ? (document.getElementById(MAIN_CONTENT_ID) ?? true) : true
        }
      />
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
};
