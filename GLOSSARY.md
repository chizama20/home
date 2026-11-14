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

**Audit Log**:
An append-only record of every mutation to org-owned data. Records who (Member), what (action string + before/after snapshots), and when. Never contains passwords, tokens, or auth secrets. Retained for six years.
_Avoid_: Activity log, change log, history
