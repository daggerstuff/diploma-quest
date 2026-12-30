import AVFoundation

final class ArcadeAudio {
    static let shared = ArcadeAudio()

    private let engine = AVAudioEngine()
    private let queue = DispatchQueue(label: "diplomaquest.arcade-audio")
    private var players: [AVAudioPlayerNode] = []
    private var buffers: [ArcadeSoundCue: AVAudioPCMBuffer] = [:]
    private var nextPlayer = 0
    private var configured = false
    private var active = false

    private init() {}

    func setActive(_ active: Bool) {
        queue.async { [weak self] in
            guard let self else { return }
            self.active = active
            if !active { self.stopOnQueue() }
        }
    }

    func play(_ cue: ArcadeSoundCue) {
        queue.async { [weak self] in self?.playOnQueue(cue) }
    }

    func stop() {
        queue.async { [weak self] in self?.stopOnQueue() }
    }

    private func stopOnQueue() {
        for player in players { player.stop() }
    }

    private func playOnQueue(_ cue: ArcadeSoundCue) {
        guard active, ensureReady(), let buffer = buffers[cue] else { return }
        let player = players[nextPlayer % players.count]
        nextPlayer += 1
        player.stop()
        player.scheduleBuffer(buffer, at: nil, options: [], completionHandler: nil)
        player.play()
    }

    private func ensureReady() -> Bool {
        if !configured {
            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
                try session.setActive(true)
                guard let format = AVAudioFormat(standardFormatWithSampleRate: ArcadeSynth.sampleRate, channels: 1) else {
                    return false
                }
                for _ in 0..<4 {
                    let player = AVAudioPlayerNode()
                    engine.attach(player)
                    engine.connect(player, to: engine.mainMixerNode, format: format)
                    players.append(player)
                }
                for cue in ArcadeSoundCue.allCases {
                    let samples = ArcadeSynth.samples(for: cue)
                    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)) else { continue }
                    buffer.frameLength = AVAudioFrameCount(samples.count)
                    samples.withUnsafeBufferPointer { source in
                        guard let base = source.baseAddress, let channel = buffer.floatChannelData?[0] else { return }
                        channel.update(from: base, count: samples.count)
                    }
                    buffers[cue] = buffer
                }
                configured = true
            } catch {
                return false
            }
        }
        if engine.isRunning { return true }
        do {
            try AVAudioSession.sharedInstance().setActive(true)
            engine.prepare()
            try engine.start()
            return true
        } catch {
            return false
        }
    }
}
