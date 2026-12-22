# Group Home

A workforce and operations platform for Adult Foster Care (AFC) operators: scheduling, time clock and timesheets first, then resident care.

## Language

**Home**:
One licensed AFC house run by an operator (e.g. Merritt, Dixie, Southfield). Each has its own time zone.
_Avoid_: House, location, facility, site

**Staff**:
A person who works shifts at one or more Homes. Also the name of the non-admin role.
_Avoid_: Caregiver, DCW, employee, worker

**Org**:
A licensed AFC operator (e.g. Precious AFC Home, Inc.). Top-level tenant. Owns all Homes, Members, and data.
_Avoid_: Company, tenant, account, organization (use "org" in code)

**Member**:
A User's role in one specific Org. A person is a Member, not a User, once they join an org. Has a role (Admin or Staff) and a status (active or deactivated). Never deleted — only deactivated.
_Avoid_: User (use User only for the auth record), account

**Admin**:
The Member role with full access: manages Homes, Team, Settings, Shifts, and Timesheets.
_Avoid_: Manager, Owner, Superuser

**Active Home**:
A Home that has not been archived. The minimum number of Active Homes per Org is one (enforced at archive time).
_Avoid_: "Open home", "current home"

**Primary Home**:
The Home a Member is primarily assigned to. Used as the default in the home switcher and schedule builder. Can be unset. Remains set even if that Home is later archived — callers must handle a stale primaryHomeId.
_Avoid_: "Default home", "assigned home"

**Org Status**:
Where an Org stands in platform review: Pending Org (awaiting review), Approved, Rejected, or Suspended. Only an Approved Org can be used.
_Avoid_: Bare "pending" (say "pending org"), "active org"

**Platform Admin**:
A person who operates the platform itself and reviews Orgs. Not a Member of any Org by virtue of the role, and gains no access to Org data.
_Avoid_: Super admin, superuser, site admin

**Deactivated Member**:
A Member who no longer has access to their Org. The Member is kept, never deleted, and can become active again.
_Avoid_: Removed, deleted, fired, inactive member

**Last Admin**:
The only active Admin left in an Org. An Org must always keep at least one, so the Last Admin can't be demoted or deactivated.
_Avoid_: Owner

## Joining an Org

**Invite**:
An Admin's offer for a specific email address to join their Org with a given role (and optionally a Primary Home). Addressed to an email, not to a User; it is accepted by a User whose Verified Email matches.
_Avoid_: Invitation link, signup link, join request

**Invite Status**:
Pending Invite (sent, not yet accepted), Accepted, Revoked (withdrawn by an Admin), or Expired (a Pending Invite past its expiry).
_Avoid_: Bare "pending" (say "pending invite"), "cancelled", "used"

**Verified Email**:
An email address its User has proven they control. Only a Verified Email can accept an Invite.
_Avoid_: Confirmed email, validated email

## Scheduling

**Shift**:
A block of time someone works at one Home, from a start to an end. It belongs to the calendar day (in that Home's time zone) on which it starts, even when it runs past midnight.
_Avoid_: slot, AM/PM/overnight as types

**Open Shift**:
A Shift with nobody assigned yet. Staff can ask to take it.
_Avoid_: unassigned shift, empty shift

**Draft Shift**:
A Shift only Admins can see, still being planned.
_Avoid_: unpublished shift, pending shift

**Published Shift**:
A Shift Staff can see. Changes to it reach Staff right away.
_Avoid_: live shift, posted shift

**Shift Request**:
A Staff member asking to take an Open Shift (a claim) or to give up their own Shift (a drop). An Admin approves or denies it. Always say "pending request", never bare "pending".
_Avoid_: swap (not offered yet), bid

**Week Start**:
The day of the week an Org's schedule week begins, set once for the whole Org.
_Avoid_: pay week (that's Step 9's pay period)

## Availability and time off

**Availability**:
The hours a Member is usually free to work, set per day of the week in their own time zone (their Primary Home's). It is a standing pattern, not a request: no one approves it, and an Admin may change it for them. A Member who has never set it counts as free at all times.
_Avoid_: schedule, preferences, unavailability (as the name of the feature)

**Free Hours**:
One stretch of time within a day's Availability, such as Mon 7:00 AM – 3:00 PM, or Sat 11:00 PM – Sun 7:00 AM overnight. A day can have a few, or be free all day.
_Avoid_: window, slot, block

**Not Free**:
Any time outside a Member's Free Hours once they have set their Availability. Assigning them then is allowed, with a warning.
_Avoid_: unavailable (in UI copy), blocked, off (that's Time Off)

**Upcoming Availability**:
A change to Availability that starts on a later date. The current pattern applies until then, and the new one takes over on its own. A Member has at most one at a time.
_Avoid_: draft availability, future schedule, pending availability

**Time Off**:
A span of time a Member has asked not to work, either whole days or specific hours. It counts only once approved. Days someone simply isn't scheduled are not Time Off.
_Avoid_: day off (for unscheduled days), leave, PTO, vacation, absence

**Time-Off Request**:
A Member asking for Time Off. An Admin approves or denies it. It is a pending time-off request until answered, and can also end up denied, cancelled or expired (still pending when its time passed). Approving it takes the Member off any Shifts in that time; those become Open Shifts unless the Admin keeps them assigned.
_Avoid_: bare "pending" (say "pending time-off request"), leave request, PTO request

**Requests Inbox**:
The one place an Admin answers what Staff have asked for: Shift Requests, Time-Off Requests and Correction Requests together, soonest first.
_Avoid_: approval queue (in UI copy), tasks, to-dos

**Coverage Gap**:
A stretch of time when a Home would have no one assigned to a Shift, shown to an Admin before they approve Time Off that would cause it. It reflects the licensing reading that a Home always needs at least one direct care staff on duty.
_Avoid_: understaffed (implies a headcount rule), hole, short-staffed

## Time clock

**Punch**:
One stretch of work by one Member at one Home: when they clocked in and, once it ends, when they clocked out. Clocking in and out records the moment it happens, from the server's clock. The one time a person enters themselves is when they left after a Missed Clock-out, and an Admin always checks that. A Punch is usually tied to the Shift it was worked for, but stays a separate record: the Shift is the plan, the Punch is what happened. Hours are exactly the punched time, with no rounding, breaks or sleep time taken off.
_Avoid_: timesheet (that's a pay period's hours, Step 9), time card, entry, attendance, shift (for the worked time)

**Clock In**:
Starting a Punch. A Member does it for themselves, and it ties to their current or next Shift when one is in its Clock-In Window.
_Avoid_: sign in, check in, punch in (in UI copy)

**Clock-In Window**:
The time before a Shift starts when its Member may already Clock In: 15 minutes. Clocking in after the start is always allowed and is marked Late.
_Avoid_: grace period, early window (in UI copy)

**Clock Out**:
Ending an Open Punch. Only the Member does it themselves; an Admin instead sets the clock-out time, with a note.
_Avoid_: sign out, check out, punch out (in UI copy)

**Open Punch**:
A Punch with a clock-in and no clock-out yet: the Member is clocked in now. A Member has at most one at a time across every Home, so nobody counts as on duty in two places at once.
_Avoid_: active punch, live punch, running shift

**Late**:
A mark on a Shift's first Punch when the clock-in came 5 minutes or more after the Shift started. It records what happened; it never blocks anyone or changes their hours.
_Avoid_: tardy, no-show (that's a Shift with no Punch at all)

**Unscheduled Punch**:
A Punch not tied to any Shift, made when someone clocks in without being on the schedule (a call-in or a hold-over). The Member picks the Home, and Admins see it marked for review.
_Avoid_: extra shift, off-schedule shift, ad-hoc punch

**Missed Clock-out**:
An Open Punch still open well after it should have ended: 30 minutes after its Shift ends, or 12 hours after clock-in for an Unscheduled Punch. The person and the Admins are told, but the Punch is never closed for them: a person always says when it really ended.
_Avoid_: auto clock-out, forgotten punch, stale punch

**Who's On Now**:
The Admin's view of one Home at this moment: who is clocked in there, who should be (their Shift has started) but isn't, and any Missed Clock-outs.
_Avoid_: roster, attendance, live staff

**Punch Edit**:
An Admin changing a Punch's times, Home or Shift, setting its clock-out, adding a forgotten Punch, or Voiding one. Each needs a short note saying why, seen only by Admins, and the Punch keeps its original times and every change. The Member is told their hours changed, but never sees the note.
_Avoid_: adjustment, override, timesheet edit

**Correction Request**:
A Member telling an Admin a Punch is wrong, through the Requests Inbox: either saying when they left after a Missed Clock-out, or asking for a fix to a finished Punch's times. Staff never edit Punches themselves. A reported leaving time counts straight away and waits for an Admin to confirm or change it; a fix changes nothing until approved. It has no time limit: it waits until answered.
_Avoid_: dispute, edit request, bare "pending" (say "pending correction request"); "Ask for a fix" is the button, not the term

**Void**:
Cancelling a Punch that shouldn't count, such as a clock-in by mistake. The Punch is kept, marked void, with who did it and why; it no longer counts toward hours. Punches are never deleted, and are kept at least three years.
_Avoid_: delete, remove (in records), cancel

## Records

**Audit Log**:
An append-only record of every mutation to org-owned data. Records who (Member), what (action string + before/after snapshots), and when. Never contains passwords, tokens, or auth secrets. Retained for six years.
_Avoid_: Activity log, change log, history
