"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftIcon, EllipsisIcon, PlusIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthFlows } from "@/features/auth/api/use-auth-flows";
import { useCurrentUser } from "@/features/auth/api/use-current-user";
import { useCurrentHome } from "@/features/homes/components/current-home-provider";
import type { Home } from "@/features/homes/api/use-homes";
import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { subPagePath } from "@/features/orgs/sections";
import { IdleGate } from "@/features/session/components/idle-gate";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { localDateString } from "../../../../convex/lib/localTime";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useArchivedHomes, type ArchivedHome } from "../api/use-archived-homes";
import { useResidentActions } from "../api/use-resident-actions";
import { useComplianceInputs } from "../api/use-compliance-inputs";
import { useListGrant } from "../api/use-resident-grant";
import { REGISTER_PAGE_SIZE, useRegister, useResidentList } from "../api/use-residents";
import { formsDueById } from "../lib/compliance-view";
import { isResidentView, residentViewUrl } from "../lib/resident-view";
import { AddResidentDialog } from "./add-resident-dialog";
import { FaceSheetLoading } from "./face-sheet";
import { RegisterList, RegisterLoading } from "./register-list";
import { ResidentList, ResidentListLoading } from "./resident-list";
import { ResidentProfile } from "./resident-profile";
import { ResidentTabs, type ResidentTab } from "./resident-tabs";
import { ResidentsBoundary, ResidentsError } from "./residents-error";

const DAY_TICK_MS = 60_000;

// List and detail side by side from lg (1024 px) up; one column below,
// where opening a resident shows the face sheet full width.
const SPLIT = "lg:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)] xl:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]";

type Opened = {
  homeId: Id<"homes">;
  residentId: Id<"residents">;
  // Bumped on every open: the profile remounts (and opens its grant again)
  // even when the same resident is opened twice.
  count: number;
  moveBackIn: { homeId: string; admittedOn: string } | null;
};

// Which resident is open lives in memory, never in the URL. ?view=resident
// only says "a resident is open", so the phone's Back closes the sheet; a
// refresh drops it and shows the list. Kept above the idle gate, so
// unlocking returns to the same resident without touching history.
const useOpenResident = (homeId: Id<"homes"> | null) => {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const viewing = isResidentView(params);
  const [opened, setOpened] = useState<Opened | null>(null);
  const search = params.toString();
  const current = viewing && opened !== null && opened.homeId === homeId ? opened : null;

  useEffect(() => {
    if (viewing && current === null && homeId !== null) router.replace(residentViewUrl(pathname, search, false));
  }, [viewing, current, homeId, router, pathname, search]);

  const open = (residentId: Id<"residents">, moveBackIn: Opened["moveBackIn"] = null) => {
    if (homeId === null) return;
    setOpened((was) => ({ homeId, residentId, count: (was?.count ?? 0) + 1, moveBackIn }));
    if (!viewing) router.push(residentViewUrl(pathname, search, true));
  };
  const close = () => router.back();
  return { opened: current, open, close };
};

type OpenResident = ReturnType<typeof useOpenResident>;

// The Residents page: one home at a time (the header's switcher). Locked
// by the idle gate after 15 minutes; the section remounts on unlock and on
// a home switch, so the view grants are opened again.
export const ResidentsScreen = () => {
  const { currentHome } = useCurrentHome();
  const { data: user } = useCurrentUser();
  const { signOut } = useAuthFlows();
  const resident = useOpenResident(currentHome?._id ?? null);

  return (
    <IdleGate userId={user?.userId ?? null} name={user?.name ?? null} onSignOut={() => signOut()}>
      {currentHome === null ? (
        <ResidentsLoading />
      ) : (
        <ResidentsBoundary key={currentHome._id} what="list">
          <ResidentsSection home={currentHome} resident={resident} />
        </ResidentsBoundary>
      )}
    </IdleGate>
  );
};

// After the sheet closes: back to the row that opened it, else the list.
const useFocusReturn = (openId: Id<"residents"> | null, listRef: RefObject<HTMLDivElement | null>) => {
  const lastOpened = useRef<Id<"residents"> | null>(null);
  useEffect(() => {
    if (openId !== null) {
      lastOpened.current = openId;
      return;
    }
    const last = lastOpened.current;
    if (last === null) return;
    lastOpened.current = null;
    const rows = listRef.current?.querySelectorAll<HTMLElement>(`[data-resident-id="${CSS.escape(last)}"]`) ?? [];
    const visible = [...rows].find((row) => row.offsetParent !== null);
    (visible ?? listRef.current)?.focus();
  }, [openId, listRef]);
};

const ResidentsSection = ({ home, resident }: { home: Home; resident: OpenResident }) => {
  const { role, slug } = useCurrentOrg();
  const { homes } = useCurrentHome();
  const isAdmin = role === "admin";
  const grant = useListGrant(home._id);
  const list = useResidentList(home._id, grant.ready);
  const compliance = useComplianceInputs(home._id, grant.ready);
  const now = useNow(DAY_TICK_MS);
  const today = localDateString(now, home.timezone);
  const formsDue = useMemo(() => formsDueById(compliance ?? [], today), [compliance, today]);
  const actions = useResidentActions();
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<ResidentTab>("living");
  const [announcement, setAnnouncement] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const archivedHomes = useArchivedHomes();
  const [archived, setArchived] = useState<ArchivedHome | null>(null);
  const opened = resident.opened;
  useFocusReturn(opened?.residentId ?? null, listRef);

  if (grant.error) return <ResidentsError error={grant.error} what="list" onRetry={grant.retry} />;

  const addButton = isAdmin && (
    <Button size="lg" className="h-11 md:h-8" onClick={() => setAdding(true)}>
      <PlusIcon aria-hidden="true" />
      Add resident
    </Button>
  );
  // The empty list carries its own Add button; everywhere else it's here.
  const headerAdd = list !== undefined && (list.rows.length > 0 || tab === "register");

  const living =
    list === undefined ? (
      <ResidentListLoading />
    ) : (
      <div className="space-y-2">
        <ResidentList
          homeName={home.name}
          rows={list.rows}
          today={today}
          isAdmin={isAdmin}
          openId={opened?.residentId ?? null}
          onOpen={(id) => resident.open(id as Id<"residents">)}
          addAction={addButton}
          formsDue={formsDue}
        />
        {list.truncated && (
          <p className="text-xs text-muted-foreground">Showing the first {list.rows.length} residents.</p>
        )}
      </div>
    );

  const isOpen = opened !== null;

  return (
    <div className="space-y-4">
      <span role="status" className="sr-only">
        {announcement}
      </span>
      <div className={cn("flex flex-wrap items-center justify-between gap-2", isOpen && "max-lg:hidden")}>
        <p className="min-w-0 text-sm text-muted-foreground">
          {isAdmin ? `Everyone living at ${home.name}, and everyone who has.` : `Who lives at ${home.name}.`}
        </p>
        {isAdmin && (
          <div className="flex items-center gap-2">
            {headerAdd && addButton}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="icon" className="size-11 md:size-8" />}>
                <EllipsisIcon aria-hidden="true" />
                <span className="sr-only">More resident pages</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem render={<Link href={subPagePath(slug, "access-log")} />}>Access log</DropdownMenuItem>
                {archivedHomes.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Archived homes</DropdownMenuLabel>
                      {archivedHomes.map((h) => (
                        <DropdownMenuItem key={h._id} onClick={() => setArchived(h)}>
                          {h.name}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      <div className={cn("grid gap-4", SPLIT)}>
        <div
          ref={listRef}
          tabIndex={-1}
          aria-label={`Residents at ${home.name}`}
          className={cn("min-w-0 rounded-lg outline-none", isOpen && "max-lg:hidden")}
        >
          {isAdmin && archived !== null ? (
            <ArchivedRegister home={archived} onBack={() => setArchived(null)} onOpen={(id) => resident.open(id)} />
          ) : isAdmin ? (
            <ResidentTabs
              value={tab}
              onValueChange={setTab}
              living={living}
              register={<RegisterPanel home={home} granted={grant.ready} onOpen={(id) => resident.open(id)} />}
            />
          ) : (
            living
          )}
        </div>
        <div className={cn("min-w-0", !isOpen && "max-lg:hidden")}>
          {opened === null ? (
            <p className="hidden rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground lg:block">
              Pick a resident to see their face sheet.
            </p>
          ) : (
            <ResidentsBoundary key={`${opened.residentId}#${opened.count}`} what="resident" onClose={resident.close}>
              <ResidentProfile
                residentId={opened.residentId}
                today={today}
                onClose={resident.close}
                announce={setAnnouncement}
                moveBackIn={opened.moveBackIn}
              />
            </ResidentsBoundary>
          )}
        </div>
      </div>

      {isAdmin && (
        <AddResidentDialog
          open={adding}
          onOpenChange={setAdding}
          homes={(homes ?? []).map((h) => ({ id: h._id, name: h.name }))}
          homeId={home._id}
          today={today}
          onAdd={(r, allowDuplicate) =>
            actions.create(r, allowDuplicate).then(({ residentId: created }) => {
              setAnnouncement("Resident added.");
              resident.open(created);
            })
          }
          onOpenExisting={(existing, chosen) =>
            resident.open(existing.residentId as Id<"residents">, chosen)
          }
        />
      )}
    </div>
  );
};

// An archived home's register (admins): its own list grant, read-only.
// Opening a resident from it shows their profile beside it as usual.
const ArchivedRegister = ({
  home,
  onBack,
  onOpen,
}: {
  home: ArchivedHome;
  onBack: () => void;
  onOpen: (id: Id<"residents">) => void;
}) => {
  const grant = useListGrant(home._id);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  return (
    <section aria-labelledby="archived-register" className="space-y-3">
      <Button variant="ghost" size="lg" className="-ml-2 h-11 md:h-8" onClick={onBack}>
        <ArrowLeftIcon aria-hidden="true" />
        Back to current residents
      </Button>
      <h2 ref={headingRef} id="archived-register" tabIndex={-1} className="text-base font-semibold break-words outline-none">
        Register · {home.name} <span className="font-normal text-muted-foreground">(archived)</span>
      </h2>
      {grant.error ? (
        <ResidentsError error={grant.error} what="list" onRetry={grant.retry} />
      ) : (
        <ResidentsBoundary what="list">
          <RegisterPanel home={home} granted={grant.ready} onOpen={onOpen} />
        </ResidentsBoundary>
      )}
    </section>
  );
};

// The register reads under the same list grant as the list.
const RegisterPanel = ({
  home,
  granted,
  onOpen,
}: {
  home: Pick<Home, "_id" | "name">;
  granted: boolean;
  onOpen: (id: Id<"residents">) => void;
}) => {
  const register = useRegister(home._id, granted);
  if (!granted || register.status === "LoadingFirstPage") return <RegisterLoading />;
  return (
    <RegisterList
      homeName={home.name}
      rows={register.results}
      onOpen={(id) => onOpen(id as Id<"residents">)}
      onLoadMore={
        register.status === "CanLoadMore" || register.status === "LoadingMore"
          ? () => register.loadMore(REGISTER_PAGE_SIZE)
          : undefined
      }
      loadingMore={register.status === "LoadingMore"}
    />
  );
};

export const ResidentsLoading = () => (
  <div className="space-y-4">
    <span role="status" className="sr-only">
      Loading residents
    </span>
    <Skeleton className="h-5 w-56" />
    <div className={cn("grid gap-4", SPLIT)}>
      <ResidentListLoading />
      <div className="hidden lg:block">
        <FaceSheetLoading />
      </div>
    </div>
  </div>
);
