"use client";

import { useRef, useState, type RefCallback } from "react";
import {
  ArchiveIcon,
  CheckIcon,
  ClipboardListIcon,
  EllipsisIcon,
  HouseIcon,
  PencilIcon,
  PlusIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useHomes, type Home } from "../api/use-homes";
import { timezoneLabel } from "../timezones";
import { ArchiveHomeDialog } from "./archive-home-dialog";
import { FacilityDialog } from "./facility-dialog";
import { HomeDialog } from "./home-dialog";

const SKELETON_ROWS = 3;

// Settings → Homes: every active home in the org, with add, edit and archive.
// Admin page; the server checks the role on every homes mutation.
//
// The edit and archive dialogs live here, not in the rows: homes.list drops an
// archived row before the archive mutation resolves, and a dialog inside that
// row would unmount with focus still in it. The target home is kept after
// close so the dialog's text doesn't change while it animates out.
export const HomesSettings = () => {
  const { data: homes } = useHomes();
  const [adding, setAdding] = useState(false);
  const [editTarget, setEditTarget] = useState<Home | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [facilityTarget, setFacilityTarget] = useState<Home | null>(null);
  const [facilityOpen, setFacilityOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<Home | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  // Confirms the last change in words, next to the list it changed.
  const [status, setStatus] = useState<string | null>(null);

  const addButtonRef = useRef<HTMLButtonElement>(null);
  const triggerRefs = useRef(new Map<Id<"homes">, HTMLButtonElement>());
  const archivedRef = useRef(false);

  const triggerFor = (home: Home | null) =>
    (home && triggerRefs.current.get(home._id)) ?? true;

  const registerTrigger =
    (homeId: Id<"homes">): RefCallback<HTMLButtonElement> =>
    (el) => {
      if (el === null) return;
      triggerRefs.current.set(homeId, el);
      return () => {
        triggerRefs.current.delete(homeId);
      };
    };

  const startEdit = (home: Home) => {
    setEditTarget(home);
    setEditOpen(true);
  };

  const startFacility = (home: Home) => {
    setStatus(null);
    setFacilityTarget(home);
    setFacilityOpen(true);
  };

  const startArchive = (home: Home) => {
    archivedRef.current = false;
    setArchiveTarget(home);
    setArchiveOpen(true);
  };

  const addButton = (
    <Button
      ref={addButtonRef}
      size="lg"
      className="h-11 md:h-8"
      onClick={() => setAdding(true)}
    >
      <PlusIcon aria-hidden="true" />
      Add home
    </Button>
  );

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">
            Each home keeps its own schedule and local time.
          </p>
          <div role="status">
            {status && (
              <p className="flex items-center gap-1.5 text-sm">
                <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
                {status}
              </p>
            )}
          </div>
        </div>
        {homes?.length !== 0 && addButton}
      </div>

      {homes === undefined ? (
        <HomesListSkeleton />
      ) : homes.length === 0 ? (
        <Empty className="min-h-64 border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HouseIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No homes yet</EmptyTitle>
            <EmptyDescription>
              Add the homes your team works in. Shifts and the time clock are set
              up per home.
            </EmptyDescription>
          </EmptyHeader>
          {addButton}
        </Empty>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {homes.map((home) => (
            <HomeRow
              key={home._id}
              home={home}
              isOnlyHome={homes.length === 1}
              triggerRef={registerTrigger(home._id)}
              onEdit={startEdit}
              onFacility={startFacility}
              onArchive={startArchive}
            />
          ))}
        </ul>
      )}

      <HomeDialog
        open={adding}
        onOpenChange={setAdding}
        onSaved={(name) => setStatus(`${name} added.`)}
        finalFocus={addButtonRef}
      />
      {editTarget && (
        <HomeDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          home={editTarget}
          onSaved={(name) => setStatus(`${name} saved.`)}
          finalFocus={() => triggerFor(editTarget)}
        />
      )}
      {facilityTarget && (
        <FacilityDialog
          home={facilityTarget}
          open={facilityOpen}
          onOpenChange={setFacilityOpen}
          onSaved={(name) => setStatus(`Facility details for ${name} saved.`)}
          finalFocus={() => triggerFor(facilityTarget)}
        />
      )}
      {archiveTarget && (
        <ArchiveHomeDialog
          home={archiveTarget}
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          onArchived={(name) => {
            archivedRef.current = true;
            setStatus(`${name} archived.`);
          }}
          // Archived: the row is gone, so land on "Add home". Cancelled: back
          // to the row's actions.
          finalFocus={() =>
            archivedRef.current ? (addButtonRef.current ?? true) : triggerFor(archiveTarget)
          }
        />
      )}
    </div>
  );
};

interface HomeRowProps {
  home: Home;
  isOnlyHome: boolean;
  triggerRef: RefCallback<HTMLButtonElement>;
  onEdit: (home: Home) => void;
  onFacility: (home: Home) => void;
  onArchive: (home: Home) => void;
}

const HomeRow = ({ home, isOnlyHome, triggerRef, onEdit, onFacility, onArchive }: HomeRowProps) => {
  // When an item opens a dialog, the menu must not pull focus back to its
  // trigger; the dialog puts focus inside itself. Escape still returns it.
  const openedDialog = useRef(false);
  const openDialog = (open: (home: Home) => void) => () => {
    openedDialog.current = true;
    open(home);
  };
  const menuFinalFocus = () => {
    const returnToTrigger = !openedDialog.current;
    openedDialog.current = false;
    return returnToTrigger;
  };

  return (
    <li className="flex items-center gap-3 py-3 pr-2 pl-4">
      <div className="min-w-0 flex-1">
        <p title={home.name} className="truncate text-sm font-medium">
          {home.name}
        </p>
        <p title={home.address} className="truncate text-xs text-muted-foreground">
          {timezoneLabel(home.timezone)}
          {home.address && ` · ${home.address}`}
        </p>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={triggerRef}
          render={<Button variant="ghost" size="icon" className="size-11 md:size-8" />}
        >
          <EllipsisIcon aria-hidden="true" />
          <span className="sr-only">Actions for {home.name}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56" finalFocus={menuFinalFocus}>
          <DropdownMenuItem onClick={openDialog(onEdit)}>
            <PencilIcon aria-hidden="true" />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem onClick={openDialog(onFacility)}>
            <ClipboardListIcon aria-hidden="true" />
            Facility details
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            disabled={isOnlyHome}
            onClick={openDialog(onArchive)}
          >
            <ArchiveIcon aria-hidden="true" />
            {isOnlyHome ? (
              <span className="flex flex-col">
                Archive
                <span className="text-xs text-muted-foreground">
                  Your only home can&apos;t be archived
                </span>
              </span>
            ) : (
              "Archive"
            )}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
};

const HomesListSkeleton = () => (
  <div aria-busy="true" className="divide-y divide-border rounded-lg border border-border bg-card">
    <span role="status" className="sr-only">
      Loading homes
    </span>
    {Array.from({ length: SKELETON_ROWS }, (_, i) => (
      <div key={i} className="flex items-center gap-3 py-3 pr-2 pl-4">
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-56 max-w-full" />
        </div>
        <Skeleton className="size-11 md:size-8" />
      </div>
    ))}
  </div>
);
