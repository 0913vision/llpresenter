# Spinner

A decorative indicator for work in progress. Use `Spinner` inside a container with `role="status"` and a meaningful accessible label; the indicator itself is hidden from assistive technology. The default size is used in dialogs, and `size="sm"` fits compact panels. Keep short waits quiet before showing a spinner.

Use `BusyMark` for indeterminate work in a property row or the status bar.
It combines the small `Spinner` and a short state label in a polite
`role="status"` region. Wait 300 ms before showing it so quick responses do
not flash a spinner. Use `DelayedBusyMark` when the row owns that delay.
