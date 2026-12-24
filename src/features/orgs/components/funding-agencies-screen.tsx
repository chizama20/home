"use client";

import { useRef, useState, type ComponentProps, type RefCallback } from "react";
import {
  CheckIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  InfoIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { getErrorMessage } from "@/lib/errors";
import type { AgencyValues } from "../../../../convex/lib/agencyPresets";
import type { Preset } from "../../../../convex/lib/settingsCore";
import { useAgencyActions } from "../api/use-agency-actions";
import { useAgencySettings } from "../api/use-agency-settings";
import {
  assignedTo,
  changeLabels,
  changesText,
  currentValues,
  defaultChangeText,
  orrSummary,
  planSave,
  presetChanges,
  presetOf,
  resetBlocker,
  residentsOn,
  withAgency,
  type Agency,
  type AgencySettings,
} from "../lib/agency-settings";
import { AgencyDialog } from "./agency-dialog";
import { ResetAgenciesDialog, type ResetPlan } from "./reset-agencies-dialog";

type Notice = { tone: "success" | "error"; text: string };

// The agency dialog's target, with the settings' rev read alongside it:
// that rev goes to the server, so another admin's save in between is
// refused rather than overwritten. `version` remounts the form on "Load
// latest".
type EditTarget = { agency: Agency | null; rev: number; version: number };

// A yes/no step before a write: a new default that moves residents, or
// removing an agency.
type Confirm =
  | { kind: "default"; agency: Agency; text: string }
  | { kind: "remove"; agency: Agency };

const SKELETON_ROWS = 2;

// Settings → Organization → Funding agencies (admins, sub-step F): who
// funds residents' care and each agency's Office of Recipient Rights. Simple
// first: the default and the list up front; numbers and the rest in the
// edit dialog. Every write goes through the shared settings layer with the
// rev and diff count the server checks.
export const FundingAgenciesScreen = () => {
  const { data: settings } = useAgencySettings();
  if (settings === undefined) return <AgenciesSkeleton />;
  const preset = presetOf(settings);
  if (preset === undefined) {
    return (
      <div className="max-w-3xl">
        <FormAlert>These agencies use a preset this version of the app doesn&apos;t have. Reload the page.</FormAlert>
      </div>
    );
  }
  return <AgenciesBody settings={settings} preset={preset} />;
};

const AgenciesBody = ({ settings, preset }: { settings: AgencySettings; preset: Preset<AgencyValues> }) => {
  const actions = useAgencyActions();
  const current = currentValues(preset, settings);
  const changes = presetChanges(preset, current);
  const agencies: Agency[] = settings.agencies;
  const byKey = (key: string) => agencies.find((a) => a.key === key);

  const [notice, setNotice] = useState<Notice | null>(null);
  // One write at a time: every control that saves is off while one runs.
  const [writing, setWriting] = useState(false);
  // Kept after close so the dialog's text doesn't change while it animates out.
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [resetPlan, setResetPlan] = useState<ResetPlan | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetOpenings, setResetOpenings] = useState(0);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const addButtonRef = useRef<HTMLButtonElement>(null);
  const resetButtonRef = useRef<HTMLButtonElement>(null);
  const defaultSelectRef = useRef<HTMLSelectElement>(null);
  const triggerRefs = useRef(new Map<string, HTMLButtonElement>());
  const registerTrigger =
    (key: string): RefCallback<HTMLButtonElement> =>
    (el) => {
      if (el === null) return;
      triggerRefs.current.set(key, el);
      return () => {
        triggerRefs.current.delete(key);
      };
    };
  // Back to the row's trigger, else Add agency (a new or removed row).
  const focusBack = (key: string | undefined) => {
    const trigger = key === undefined ? undefined : triggerRefs.current.get(key);
    return trigger?.isConnected ? trigger : (addButtonRef.current ?? true);
  };

  const write = async <T,>(task: () => Promise<T>): Promise<T> => {
    setWriting(true);
    try {
      return await task();
    } finally {
      setWriting(false);
    }
  };

  // Saves `desired` against `rev`; false when nothing changed.
  const saveValues = (desired: AgencyValues, rev: number) =>
    write(async () => {
      const plan = planSave(preset, current, desired);
      if (plan.confirmDiffCount === 0) return false;
      await actions.save(plan.overrides, rev, plan.confirmDiffCount);
      return true;
    });

  const failed = (fallback: string) => (err: unknown) =>
    setNotice({ tone: "error", text: getErrorMessage(err, fallback) });

  const startEdit = (agency: Agency | null) => {
    setNotice(null);
    setEdit({ agency, rev: settings.rev, version: 0 });
    setEditOpen(true);
  };

  const onSaveAgency = async (agency: Agency) => {
    if (edit === null) return;
    const saved = await saveValues(withAgency(current, agency), edit.rev);
    setNotice({
      tone: "success",
      text: !saved ? "No changes to save." : edit.agency === null ? `${agency.shortName} added.` : `${agency.shortName} saved.`,
    });
  };

  // An edit keeps its key and re-reads the agency; an add keeps what was
  // typed and only takes the new rev.
  const loadLatest = () =>
    setEdit((was) =>
      was === null
        ? was
        : was.agency === null
          ? { ...was, rev: settings.rev }
          : { agency: byKey(was.agency.key) ?? was.agency, rev: settings.rev, version: was.version + 1 },
    );

  const toggleHidden = (agency: Agency) => {
    setNotice(null);
    saveValues(withAgency(current, { ...agency, hidden: !agency.hidden }), settings.rev)
      .then(() =>
        setNotice({
          tone: "success",
          text: agency.hidden
            ? `${agency.shortName} can be chosen again.`
            : `${agency.shortName} hidden. Residents already on it keep it.`,
        }),
      )
      .catch(failed(`Could not update ${agency.shortName}. Try again.`));
  };

  const saveDefault = (agency: Agency) =>
    saveValues({ ...current, defaultAgencyKey: agency.key }, settings.rev).then(() =>
      setNotice({ tone: "success", text: `${agency.shortName} is now the default.` }),
    );

  const changeDefault = (key: string) => {
    const agency = byKey(key);
    if (agency === undefined) return;
    setNotice(null);
    const text = defaultChangeText(settings, agency.shortName);
    if (text === null) {
      saveDefault(agency).catch(failed("Could not change the default. Try again."));
      return;
    }
    setConfirm({ kind: "default", agency, text });
    setConfirmOpen(true);
  };

  const startRemove = (agency: Agency) => {
    setNotice(null);
    setConfirm({ kind: "remove", agency });
    setConfirmOpen(true);
  };

  const remove = (agency: Agency) =>
    saveValues({ ...current, customAgencies: current.customAgencies.filter((a) => a.key !== agency.key) }, settings.rev).then(
      () => setNotice({ tone: "success", text: `${agency.shortName} removed.` }),
    );

  const setUp = () => {
    setNotice(null);
    write(() => actions.materialize())
      .then(() => {
        setNotice({ tone: "success", text: "Funding agencies set up." });
        addButtonRef.current?.focus();
      })
      .catch(failed("Could not set up the agencies. Try again."));
  };

  const livePlan: ResetPlan = {
    presetLabel: preset.label,
    rev: settings.rev,
    count: changes.length,
    labels: changeLabels(changes, current, preset.values),
    defaultNote:
      current.defaultAgencyKey === preset.values.defaultAgencyKey
        ? null
        : defaultChangeText(settings, preset.values.agencies[preset.values.defaultAgencyKey]?.shortName ?? "the preset's default"),
  };
  const blocker = changes.length === 0 ? null : resetBlocker(settings, current);
  const startReset = () => {
    setNotice(null);
    setResetPlan(livePlan);
    setResetOpenings((n) => n + 1);
    setResetOpen(true);
  };

  const choosable = agencies.filter((agency) => !agency.hidden);

  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          The agencies that fund your residents&apos; care, and the rights office to tell about an incident.
        </p>
        <div role="status">
          {notice?.tone === "success" && (
            <p className="flex items-center gap-1.5 text-sm break-words">
              <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
              {notice.text}
            </p>
          )}
        </div>
      </div>

      {notice?.tone === "error" && <FormAlert>{notice.text}</FormAlert>}

      {!settings.materialized && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-4 py-3">
          <p className="flex min-w-0 flex-1 basis-64 items-start gap-2 text-sm">
            <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            Not set up yet. These are the Michigan defaults. Set them up before go-live so an app update can&apos;t
            change them.
          </p>
          <Button size="lg" className="h-11 md:h-8" onClick={setUp} disabled={writing}>
            Set up funding agencies
          </Button>
        </div>
      )}

      <section aria-labelledby="default-agency-label" className="rounded-lg border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <label id="default-agency-label" htmlFor="default-agency" className="block text-sm font-medium">
              Default agency
            </label>
            <p id="default-agency-hint" className="text-xs text-muted-foreground">
              Residents with no agency chosen use this one
              {settings.unsetResidents > 0 &&
                ` (${settings.unsetResidents} ${settings.unsetResidents === 1 ? "resident" : "residents"} now)`}
              .
            </p>
          </div>
          <NativeSelect
            ref={defaultSelectRef}
            id="default-agency"
            size="lg"
            className="w-full sm:w-56"
            value={confirm?.kind === "default" && confirmOpen ? confirm.agency.key : current.defaultAgencyKey}
            onChange={(e) => changeDefault(e.target.value)}
            disabled={writing}
            aria-describedby="default-agency-hint"
          >
            {choosable.map((agency) => (
              <NativeSelectOption key={agency.key} value={agency.key}>
                {agency.shortName}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </section>

      <section aria-labelledby="agencies-heading" className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
          <div className="min-w-0">
            <h2 id="agencies-heading" className="text-sm font-medium">
              Agencies
            </h2>
            <p className="text-xs text-muted-foreground">
              Based on the {preset.label} preset · {changes.length === 0 ? "no changes" : changesText(changes.length)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {changes.length > 0 && (
              <Button
                ref={resetButtonRef}
                variant="outline"
                size="lg"
                className="h-11 md:h-8"
                onClick={startReset}
                disabled={writing || blocker !== null}
              >
                Reset to preset
              </Button>
            )}
            <Button ref={addButtonRef} size="lg" className="h-11 md:h-8" onClick={() => startEdit(null)} disabled={writing}>
              <PlusIcon aria-hidden="true" />
              Add agency
            </Button>
          </div>
        </div>
        {blocker !== null && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <InfoIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            Reset to preset removes agencies you added. {blocker}
          </p>
        )}
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {agencies.map((agency) => (
            <AgencyRow
              key={agency.key}
              agency={agency}
              isDefault={agency.key === current.defaultAgencyKey}
              isCustom={current.customAgencies.some((a) => a.key === agency.key)}
              residents={residentsOn(settings, agency.key)}
              assigned={assignedTo(settings, agency.key)}
              writing={writing}
              triggerRef={registerTrigger(agency.key)}
              onEdit={() => startEdit(agency)}
              onToggleHidden={() => toggleHidden(agency)}
              onRemove={() => startRemove(agency)}
            />
          ))}
        </ul>
      </section>

      {edit && (
        <AgencyDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          agency={edit.agency}
          version={edit.version}
          onSave={onSaveAgency}
          onLoadLatest={loadLatest}
          finalFocus={() => focusBack(edit.agency?.key)}
        />
      )}
      {resetPlan && (
        <ResetAgenciesDialog
          key={resetOpenings}
          plan={resetPlan}
          livePlan={livePlan}
          open={resetOpen}
          onOpenChange={setResetOpen}
          onConfirm={(plan) =>
            write(() => actions.resetToPreset(plan.rev, plan.count)).then(() =>
              setNotice({ tone: "success", text: "Agencies reset to the preset." }),
            )
          }
          // Reset gone (no changes left): land on Add agency.
          finalFocus={() =>
            resetButtonRef.current?.isConnected ? resetButtonRef.current : (addButtonRef.current ?? true)
          }
        />
      )}
      {confirm && (
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          {...(confirm.kind === "default"
            ? {
                title: `Make ${confirm.agency.shortName} the default?`,
                description: confirm.text,
                confirmLabel: "Make default",
                pendingLabel: "Saving…",
                destructive: false,
                onConfirm: () => saveDefault(confirm.agency),
                fallback: "Could not change the default. Try again.",
                finalFocus: defaultSelectRef,
              }
            : {
                title: `Remove ${confirm.agency.shortName}?`,
                description: "No resident is on it. You can add it again later.",
                confirmLabel: "Remove agency",
                pendingLabel: "Removing…",
                destructive: true,
                onConfirm: () => remove(confirm.agency),
                fallback: `Could not remove ${confirm.agency.shortName}. Try again.`,
                finalFocus: () => focusBack(confirm.agency.key),
              })}
        />
      )}
    </div>
  );
};

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  pendingLabel: string;
  destructive: boolean;
  // Rejects with the server error, shown here; the dialog stays open.
  onConfirm: () => Promise<unknown>;
  fallback: string;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
}

// The yes/no step for a new default or a removal.
const ConfirmDialog = ({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  pendingLabel,
  destructive,
  onConfirm,
  fallback,
  finalFocus,
}: ConfirmDialogProps) => {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = () => {
    setError(null);
    setPending(true);
    onConfirm()
      .then(() => onOpenChange(false))
      .catch((err: unknown) => setError(getErrorMessage(err, fallback)))
      .finally(() => setPending(false));
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (!next) setError(null);
        onOpenChange(next);
      }}
    >
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FormAlert>{error}</FormAlert>}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" className="h-11" disabled={pending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            size="lg"
            className="h-11"
            onClick={run}
            disabled={pending}
          >
            {pending ? pendingLabel : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

interface AgencyRowProps {
  agency: Agency;
  isDefault: boolean;
  isCustom: boolean;
  // Everyone on it (the default counts residents with none chosen).
  residents: number;
  // Assigned by name: what blocks removing it.
  assigned: number;
  writing: boolean;
  triggerRef: RefCallback<HTMLButtonElement>;
  onEdit: () => void;
  onToggleHidden: () => void;
  onRemove: () => void;
}

const AgencyRow = ({
  agency,
  isDefault,
  isCustom,
  residents,
  assigned,
  writing,
  triggerRef,
  onEdit,
  onToggleHidden,
  onRemove,
}: AgencyRowProps) => {
  // An item that opens a dialog mustn't pull focus back to the trigger.
  const openedDialog = useRef(false);
  const opening = (open: () => void) => () => {
    openedDialog.current = true;
    open();
  };
  const numbers = orrSummary(agency);
  const removeHint = isDefault ? "Choose another default first" : assigned > 0 ? "Residents are on it. Hide it instead" : null;

  return (
    <li className="flex items-start gap-3 py-3 pr-2 pl-4">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium break-words">{agency.shortName}</span>
          {isDefault && <Badge variant="secondary">Default</Badge>}
          {!agency.verified && (
            <Badge variant="warning">
              <TriangleAlertIcon aria-hidden="true" />
              Not verified
            </Badge>
          )}
          {agency.hidden && <Badge variant="outline">Hidden</Badge>}
        </p>
        <p className="text-xs break-words text-muted-foreground">
          {agency.name}
          {residents > 0 && ` · ${residents} ${residents === 1 ? "resident" : "residents"}`}
        </p>
        <p className={numbers === null || !agency.hasOrr ? "text-xs text-muted-foreground" : "text-xs break-words"}>
          {!agency.hasOrr ? "No rights office" : (numbers ?? "No rights office numbers yet")}
        </p>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={triggerRef}
          disabled={writing}
          render={<Button variant="ghost" size="icon" className="size-11 shrink-0 md:size-8" />}
        >
          <EllipsisIcon aria-hidden="true" />
          <span className="sr-only">Actions for {agency.shortName}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-64"
          finalFocus={() => {
            const back = !openedDialog.current;
            openedDialog.current = false;
            return back;
          }}
        >
          <DropdownMenuItem onClick={opening(onEdit)}>
            <PencilIcon aria-hidden="true" />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem disabled={isDefault && !agency.hidden} onClick={onToggleHidden}>
            {agency.hidden ? <EyeIcon aria-hidden="true" /> : <EyeOffIcon aria-hidden="true" />}
            <ItemLabel hint={isDefault && !agency.hidden ? "Choose another default first" : null}>
              {agency.hidden ? "Show again" : "Hide"}
            </ItemLabel>
          </DropdownMenuItem>
          {isCustom && (
            <DropdownMenuItem variant="destructive" disabled={removeHint !== null} onClick={opening(onRemove)}>
              <Trash2Icon aria-hidden="true" />
              <ItemLabel hint={removeHint}>Remove</ItemLabel>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
};

// A menu item's label, with the reason underneath when it's disabled (the
// Team and Homes menus' pattern).
const ItemLabel = ({ hint, children }: { hint: string | null; children: string }) =>
  hint === null ? (
    children
  ) : (
    <span className="flex flex-col">
      {children}
      <span className="text-xs text-muted-foreground">{hint}</span>
    </span>
  );

const AgenciesSkeleton = () => (
  <div aria-busy="true" className="max-w-3xl space-y-6">
    <span role="status" className="sr-only">
      Loading funding agencies
    </span>
    <Skeleton className="h-4 w-80 max-w-full" />
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
      <div className="space-y-1.5">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-3 w-56 max-w-full" />
      </div>
      <Skeleton className="h-11 w-full sm:w-56" />
    </div>
    <div className="divide-y divide-border rounded-lg border border-border bg-card">
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <div key={i} className="flex items-start gap-3 py-3 pr-2 pl-4">
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-3 w-64 max-w-full" />
            <Skeleton className="h-3 w-48 max-w-full" />
          </div>
          <Skeleton className="size-11 shrink-0 md:size-8" />
        </div>
      ))}
    </div>
  </div>
);
