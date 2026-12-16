# Changelog

## 1.2.0 (2026-12-16)

- Holidays count: holiday schedules linked to an SLA schedule (child schedules of type Exclude), and excluded entries in the schedule itself, turn the bar purple and add "Holiday" to the converted time. One-off and yearly holidays are both handled. This works on forms, classic lists and Workspace.
- Workspace lists now follow each row's Task SLA where the grid exposes the row's record id, like classic lists.
- Extra one-off or yearly working time in a schedule counts as working hours.
- If an SLA schedule has no weekly hours, your popup hours are used together with the schedule's holidays.

## 1.1.0 (2026-12-16)

- Times on a task now follow its Task SLA schedule: the converted time uses the schedule's timezone, and the green, amber and red bar uses the schedule's own working hours. Task SLA records and Task SLA rows in classic lists do the same, row by row.
- Without a Task SLA, a timezone field on the task is used (time_zone, timezone, u_time_zone, u_timezone, location.time_zone, or a field you name in the popup). Otherwise your default timezone and business hours apply.
- The popup shows which timezone the last record used, and where it came from.
- Fixed: the timezone picker showed no list. It is now a searchable dropdown grouped by region, with each zone's UTC offset.
- Faster: times appear as the page loads instead of after it, and the extension does far less work while ServiceNow pages update.

## 1.0.1 (2026-12-14)

- Update notices now come from JaysDev Kit, the new home for this extension.

## 1.0.0 (2026-12-10)

- First public release.
- Converted time shown above the original on classic forms, lists, related lists, history and the Activity stream.
- Workspace support: lists, related lists, form fields and activity.
- Date-only fields and durations are left unchanged.
- Business-hours colouring, relative time, and a choice of two-line or one-line layout.
- Turn conversions on or off with Alt+T, or per instance from the popup.
- The popup tells you when a newer version is available in the store.
