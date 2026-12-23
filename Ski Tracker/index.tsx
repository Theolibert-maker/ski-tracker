import { Navigation, Script } from "scripting"
import { session } from "./services/session"
import { HomeView } from "./views/HomeView"

async function run() {
  await Navigation.present({ element: <HomeView /> })
  // Fenêtre fermée d'une autre façon (glissement vers le bas) : on n'abandonne pas la séance.
  if (session.isRunning) await session.stop()
  Script.exit()
}

run()
