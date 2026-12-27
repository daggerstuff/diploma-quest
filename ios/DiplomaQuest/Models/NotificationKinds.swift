import Foundation

// The kinds the server can produce, named for the switches that mute them (DIP-186). Delivery,
// quiet hours and the note text all stay on the server; this list only decides what the
// preferences screen shows and which key each switch writes.
enum NotificationKinds {
    static let ordered: [(key: String, label: String)] = [
        ("week-funded", "A week is funded"),
        ("evidence-accepted", "Evidence accepted"),
        ("evidence-rejected", "Evidence needs another look"),
        ("schedule-verified", "Schedule verified"),
        ("schedule-flagged", "Schedule flagged"),
        ("reward-redeemed", "Reward redeemed"),
        ("reward-fulfilled", "Reward fulfilled"),
        ("milestone-reached", "Milestone reached"),
        ("birthday-claimed", "Birthday present claimed"),
        ("birthday-wish", "Birthday wish"),
        ("weekly-goal-partial", "Weekly contract paid in part"),
        ("system", "System notes"),
    ]
}
