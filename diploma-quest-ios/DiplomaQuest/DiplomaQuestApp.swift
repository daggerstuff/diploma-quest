import SwiftUI

@main
struct DiplomaQuestApp: App {
    @StateObject private var api = QuestAPI()
    var body: some Scene {
        WindowGroup { RootView().environmentObject(api) }
    }
}
