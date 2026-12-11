import Foundation

// Autosave rules for the coursework draft editor (DIP-180, DIP-234, DIP-235).
//
// The editor sends whatever its fields held when a save started. What the dirty flag
// must be afterwards is a question about two contents only - what went over the wire
// and what the editor holds now - so the rule lives here, pure and Foundation-only,
// where the tests can drive the race without a live server or a view.

/// The three fields a draft save carries. Equality is the whole rule: a resolved save
/// clears the dirty flag only if the editor still holds exactly what it sent.
struct DraftSaveSnapshot: Equatable, Sendable {
    var assignmentRef: String
    var title: String
    var body: String
}

/// How a draft save attempt resolved on the wire.
enum DraftSaveOutcome: Equatable, Sendable {
    case saved
    case failed
}

extension DraftSaveSnapshot {
    /// The dirty flag after `outcome`, given what the editor holds when the attempt
    /// resolves. A refused save never clears it: the server never received the text,
    /// changed or not. A successful save clears it only if nothing was typed while the
    /// request was in flight; text typed during the save keeps the editor dirty so the
    /// next save carries it.
    func dirty(after outcome: DraftSaveOutcome, editorNowHolds current: DraftSaveSnapshot) -> Bool {
        switch outcome {
        case .failed:
            return true
        case .saved:
            return self != current
        }
    }
}

/// What a dismissing view should do about the editor's work. Everything is decided
/// from values captured before the first await, so no state is read after dismissal.
enum DraftDismissPlan: Equatable, Sendable {
    /// Nothing in flight, nothing dirty: just go.
    case done
    /// A save is already on the wire: leave it to finish rather than cancelling it.
    /// When its response lands it re-checks the dirty rule and re-saves if newer text
    /// landed in the meantime.
    case awaitInFlight
    /// Nothing in flight but the editor is dirty: send the captured content now, on
    /// the api object that outlives the view.
    case flush(DraftSaveSnapshot)

    /// The dismissal decision, pure so the flush path is testable.
    static func plan(dirty: Bool, saveInFlight: Bool, content: DraftSaveSnapshot) -> DraftDismissPlan {
        if saveInFlight {
            return .awaitInFlight
        }
        return dirty ? .flush(content) : .done
    }
}
