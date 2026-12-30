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
        NSLog("ArcadeAudio setActive %d", active ? 1 : 0)
        queue.async { [weak self] in
            guard let self else { return }
            self.active = active
            if !active { self.stopOnQueue() }
            NSLog("ArcadeAudio active=%d on queue", active ? 1 : 0)
        }
    }

    func play(_ cue: ArcadeSoundCue) {
        NSLog("ArcadeAudio play %@", cue.rawValue)
        queue.async { [weak self] in self?.playOnQueue(cue) }
    }

    func stop() {
        NSLog("ArcadeAudio stop")
        queue.async { [weak self] in self?.stopOnQueue() }
    }

    private func stopOnQueue() {
        NSLog("ArcadeAudio stopOnQueue %d players", players.count)
        for player in players { player.stop() }
        NSLog("ArcadeAudio stopOnQueue done")
    }

    private func playOnQueue(_ cue: ArcadeSoundCue) {
        NSLog("ArcadeAudio playOnQueue %@ active=%d", cue.rawValue, active ? 1 : 0)
        guard active, ensureReady(), let buffer = buffers[cue] else {
            NSLog("ArcadeAudio playOnQueue skipped %@", cue.rawValue)
            return
        }
        let player = players[nextPlayer % players.count]
        nextPlayer += 1
        player.stop()
        player.scheduleBuffer(buffer, at: nil, options: [], completionHandler: nil)
        player.play()
        NSLog("ArcadeAudio playOnQueue started %@", cue.rawValue)
    }

    private func ensureReady() -> Bool {
        if !configured {
            NSLog("ArcadeAudio configure begin")
            do {
                let session = AVAudioSession.sharedInstance()
                NSLog("ArcadeAudio configure category begin")
                try session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
                NSLog("ArcadeAudio configure category done")
                NSLog("ArcadeAudio configure active begin")
                try session.setActive(true)
                NSLog("ArcadeAudio configure active done")
                guard let format = AVAudioFormat(standardFormatWithSampleRate: ArcadeSynth.sampleRate, channels: 1) else {
                    return false
                }
                for _ in 0..<4 {
                    let player = AVAudioPlayerNode()
                    engine.attach(player)
                    engine.connect(player, to: engine.mainMixerNode, format: format)
                    players.append(player)
                }
                NSLog("ArcadeAudio configure players done")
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
                NSLog("ArcadeAudio configure done")
            } catch {
                NSLog("ArcadeAudio configure failed %@", String(describing: error))
                return false
            }
        }
        if engine.isRunning { return true }
        do {
            NSLog("ArcadeAudio engine start begin")
            try AVAudioSession.sharedInstance().setActive(true)
            engine.prepare()
            try engine.start()
            NSLog("ArcadeAudio engine start done")
            return true
        } catch {
            NSLog("ArcadeAudio engine start failed %@", String(describing: error))
            return false
        }
    }
}
