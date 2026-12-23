/** Annonce vocale en français (dans les AirPods si l'un est dans l'oreille). */
export async function say(text: string): Promise<void> {
  try {
    await Speech.speak(text, { voiceLanguage: "fr-FR" })
  } catch (e) {
    console.error("Annonce vocale impossible", e)
  }
}
