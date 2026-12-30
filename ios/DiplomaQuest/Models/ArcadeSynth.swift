import Foundation

// Arcade celebration audio (docs/CELEBRATION.md): the iOS cue set mirrors Android's
// ArcadeSynth so the spin tick, anticipation rise and T1/T2/T3 win stingers carry the
// same pitches. Pure sample generation keeps it testable on Linux.
enum ArcadeSoundCue: String, CaseIterable {
    case spin
    case reelStop
    case anticipate
    case payout
    case bigWin
    case jackpot
    case lose
}

enum ArcadeSynth {
    static let sampleRate = 22_050.0

    private struct Note {
        let hz: Double
        let endHz: Double
        let seconds: Double

        init(_ hz: Double, _ endHz: Double? = nil, seconds: Double = 0.085) {
            self.hz = hz
            self.endHz = endHz ?? hz
            self.seconds = seconds
        }
    }

    private static func notes(for cue: ArcadeSoundCue) -> [Note] {
        switch cue {
        case .spin:
            return [Note(330), Note(440), Note(660)]
        case .reelStop:
            return [Note(660, 440, seconds: 0.055)]
        case .anticipate:
            return [Note(440, seconds: 0.09), Note(554.37, seconds: 0.09), Note(659.25, seconds: 0.12)]
        case .payout:
            return [Note(880), Note(1174.66), Note(1567.98)]
        case .bigWin:
            return [Note(880), Note(1174.66), Note(1567.98), Note(2093, seconds: 0.16)]
        case .jackpot:
            return [Note(523.25), Note(659.25), Note(783.99), Note(1046.5, seconds: 0.18)]
        case .lose:
            return [Note(220, 150, seconds: 0.11)]
        }
    }

    static func samples(for cue: ArcadeSoundCue) -> [Float] {
        var result: [Float] = []
        for note in notes(for: cue) {
            let count = Int(note.seconds * sampleRate)
            var phase = 0.0
            for index in 0..<count {
                let progress = count > 1 ? Double(index) / Double(count - 1) : 0
                let attack = min(1.0, Double(index) / (sampleRate * 0.005))
                let release = min(1.0, Double(count - 1 - index) / (sampleRate * 0.025))
                let envelope = attack * release * (1.0 - 0.45 * progress)
                let wave = sin(phase) + 0.22 * sin(phase * 3) + 0.1 * sin(phase * 5)
                result.append(Float(wave * envelope * 0.30))
                phase += 2 * Double.pi * (note.hz + (note.endHz - note.hz) * progress) / sampleRate
            }
        }
        return result
    }
}
