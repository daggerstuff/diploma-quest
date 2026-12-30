import Foundation
import Network

final class ArcadeStubServer {
    static let defaultPort: UInt16 = 18893

    static let bootstrap = #"""
    {
      "initialized": true,
      "authenticated": true,
      "user": {"role": "player", "username": "tailer"},
      "player": {
        "id": "player-ui-test", "name": "Tailer", "avatar": "🦊",
        "xp": 120, "coins": 100, "studyCoins": 50, "arcadeCoins": 500,
        "fundedCents": 0, "regularFunded": false, "milestoneReserveCents": 0,
        "mysteryReserveCents": 0, "verified": [], "credits": 0,
        "level": 1, "rank": "APPRENTICE SCHOLAR"
      },
      "onboardingComplete": true,
      "curriculum": [],
      "casino": {
        "spins": 5, "weekCoins": 0, "week": "2026-12-30",
        "room": 4000, "roomCap": 4000, "betPerLine": 1, "lines": 20,
        "maxLines": 20, "betOptions": [1, 2, 5, 10], "freeRespins": 0,
        "machine": "ellies-slots"
      }
    }
    """#

    static let twoKindWin = #"""
    {
      "reels": [
        ["seven", "bell", "cherry"], ["seven", "bell", "lemon"],
        ["seven", "bell", "orange"], ["seven", "bell", "a"], ["bell", "seven", "k"]
      ],
      "wins": [{"line": 0, "symbol": "seven", "count": 4, "payout": 200, "cells": [[0, 0], [1, 0], [2, 0], [3, 0]]}],
      "payout": 200, "scatters": 0, "mode": "ticket", "betPerLine": 1, "lines": 20,
      "totalBet": 20, "ticketsWon": 0, "tickets": 4, "machine": "ellies-slots",
      "casino": {
        "spins": 5, "weekCoins": 0, "week": "2026-12-30",
        "room": 4000, "roomCap": 4000, "betPerLine": 1, "lines": 20,
        "maxLines": 20, "betOptions": [1, 2, 5, 10], "freeRespins": 0,
        "machine": "ellies-slots"
      }
    }
    """#

    static let jackpot = #"""
    {
      "reels": [
        ["seven", "seven", "seven"], ["seven", "seven", "seven"],
        ["seven", "seven", "seven"], ["seven", "bell", "bell"], ["seven", "seven", "seven"]
      ],
      "wins": [{"line": 0, "symbol": "seven", "count": 5, "payout": 40, "cells": [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]}],
      "payout": 40, "scatters": 0, "mode": "ticket", "betPerLine": 1, "lines": 20,
      "totalBet": 20, "ticketsWon": 0, "tickets": 3, "jackpotPaid": 590,
      "machine": "ellies-slots",
      "casino": {
        "spins": 5, "weekCoins": 0, "week": "2026-12-30",
        "room": 4000, "roomCap": 4000, "betPerLine": 1, "lines": 20,
        "maxLines": 20, "betOptions": [1, 2, 5, 10], "freeRespins": 0,
        "machine": "ellies-slots"
      }
    }
    """#

    private let listener: NWListener
    private let queue = DispatchQueue(label: "diplomaquest.arcade-stub-server")
    private let spins: [String]
    private var spinIndex = 0

    init(port: UInt16 = ArcadeStubServer.defaultPort, spins: [String]) throws {
        self.spins = spins
        let parameters = NWParameters.tcp
        parameters.allowLocalEndpointReuse = true
        guard let endpointPort = NWEndpoint.Port(rawValue: port) else {
            throw NSError(domain: "ArcadeStubServer", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid port"])
        }
        parameters.requiredLocalEndpoint = NWEndpoint.hostPort(host: NWEndpoint.Host("127.0.0.1"), port: endpointPort)
        listener = try NWListener(using: parameters)
    }

    func start() throws {
        let ready = DispatchSemaphore(value: 0)
        var failure: Error?
        listener.stateUpdateHandler = { state in
            switch state {
            case .ready:
                ready.signal()
            case .failed(let error):
                failure = error
                ready.signal()
            default:
                break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            self?.accept(connection)
        }
        listener.start(queue: queue)
        if ready.wait(timeout: .now() + 5) == .timedOut {
            throw NSError(domain: "ArcadeStubServer", code: 2, userInfo: [NSLocalizedDescriptionKey: "Stub server did not become ready"])
        }
        if let failure { throw failure }
    }

    func stop() {
        listener.cancel()
    }

    private func accept(_ connection: NWConnection) {
        connection.start(queue: queue)
        receive(connection, buffer: Data())
    }

    private func receive(_ connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, error in
            guard let self else {
                connection.cancel()
                return
            }
            var next = buffer
            if let data { next.append(data) }
            if let headerEnd = next.range(of: Data("\r\n\r\n".utf8)) {
                let header = String(bytes: next[..<headerEnd.lowerBound], encoding: .utf8) ?? ""
                let bodyStart = headerEnd.upperBound
                if next.count - bodyStart >= self.contentLength(of: header) {
                    self.respond(to: header, connection: connection)
                    return
                }
            }
            if isComplete || error != nil {
                connection.cancel()
                return
            }
            self.receive(connection, buffer: next)
        }
    }

    private func contentLength(of header: String) -> Int {
        for line in header.components(separatedBy: "\r\n") {
            let parts = line.split(separator: ":", maxSplits: 1)
            if parts.count == 2, parts[0].trimmingCharacters(in: .whitespaces).lowercased() == "content-length" {
                return Int(parts[1].trimmingCharacters(in: .whitespaces)) ?? 0
            }
        }
        return 0
    }

    private func respond(to header: String, connection: NWConnection) {
        let firstLine = header.components(separatedBy: "\r\n").first ?? ""
        let parts = firstLine.split(separator: " ")
        let method = parts.first.map(String.init) ?? "GET"
        let path = parts.dropFirst().first.map(String.init) ?? "/"
        let status: String
        let body: String
        if method == "GET" && path == "/api/bootstrap" {
            status = "200 OK"
            body = Self.bootstrap
        } else if method == "POST" && path == "/api/casino/spin" {
            status = "200 OK"
            let index = min(spinIndex, spins.count - 1)
            spinIndex += 1
            body = spins[index]
        } else {
            status = "404 Not Found"
            body = #"{"error":"not found"}"#
        }
        let bodyData = Data(body.utf8)
        var response = Data("HTTP/1.1 \(status)\r\nContent-Type: application/json\r\nContent-Length: \(bodyData.count)\r\nConnection: close\r\n\r\n".utf8)
        response.append(bodyData)
        connection.send(content: response, completion: .contentProcessed { _ in connection.cancel() })
    }
}
