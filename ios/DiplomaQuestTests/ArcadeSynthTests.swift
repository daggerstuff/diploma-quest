import XCTest
import SwiftUI
import UIKit
@testable import DiplomaQuest

final class ArcadeSynthTests: XCTestCase {
    func testEveryCueIsAudibleAndBrief() {
        for cue in ArcadeSoundCue.allCases {
            let samples = ArcadeSynth.samples(for: cue)
            XCTAssertFalse(samples.isEmpty, cue.rawValue)
            XCTAssertTrue(samples.count >= 882 && samples.count <= 13_230, "\(cue.rawValue) length \(samples.count)")
            let rms = sqrt(samples.reduce(0) { $0 + Double($1 * $1) } / Double(samples.count))
            XCTAssertTrue(rms > 0.02 && rms < 0.5, "\(cue.rawValue) rms \(rms)")
            XCTAssertLessThanOrEqual(samples.map { abs($0) }.max() ?? 0, 1.0, cue.rawValue)
        }
    }

    func testCueEnvelopesStartAndEndAtSilence() {
        for cue in ArcadeSoundCue.allCases {
            let samples = ArcadeSynth.samples(for: cue)
            XCTAssertEqual(samples.first ?? 1, 0, cue.rawValue)
            XCTAssertEqual(samples.last ?? 1, 0, cue.rawValue)
            XCTAssertLessThan(samples.prefix(22).map { abs($0) }.max() ?? 0, 0.25, cue.rawValue)
            XCTAssertLessThan(samples.suffix(22).map { abs($0) }.max() ?? 0, 0.06, cue.rawValue)
        }
    }

    func testPayoutNotesRiseThroughRecognizablePitches() {
        let samples = ArcadeSynth.samples(for: .payout)
        let noteSize = Int(0.085 * ArcadeSynth.sampleRate)
        for (index, pitch) in [880.0, 1174.66, 1567.98].enumerated() {
            let start = index * noteSize + 200
            let end = (index + 1) * noteSize - 200
            let note = Array(samples[start..<end])
            var crossings = 0
            for cursor in 1..<note.count where note[cursor - 1] <= 0 && note[cursor] > 0 { crossings += 1 }
            let measured = Double(crossings) * ArcadeSynth.sampleRate / Double(note.count)
            XCTAssertEqual(measured, pitch, accuracy: 20.0, "coin note \(index + 1)")
        }
    }

    func testArcadeAudioPlaysCuesAndStops() {
        let audio = ArcadeAudio.shared
        audio.setActive(true)
        audio.play(.bigWin)
        audio.play(.jackpot)
        let expectation = expectation(description: "audio queue settles")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { expectation.fulfill() }
        wait(for: [expectation], timeout: 2)
        audio.stop()
        audio.setActive(false)
    }

    func testT3TakeoverViewRenders() async {
        await MainActor.run {
            let controller = UIHostingController(rootView: ArcadeT3View(takeover: ArcadeT3Takeover(total: 590, vault: true, levelLine: nil)))
            let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
            window.rootViewController = controller
            window.makeKeyAndVisible()
            controller.view.layoutIfNeeded()
            let deadline = Date().addingTimeInterval(0.3)
            while Date() < deadline { RunLoop.current.run(until: Date().addingTimeInterval(0.05)) }
            XCTAssertNotNil(controller.view)
        }
    }
}
