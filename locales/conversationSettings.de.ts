// German for `conversationSettings.en.ts`: same keys, enforced by the type.

import type conversationSettingsEn from "./conversationSettings.en";

const conversationSettingsDe: typeof conversationSettingsEn = {
	convSettingsTitle: "Gesprächseinstellungen",
	convSettingsClose: "Schließen, ohne zu speichern",
	convSettingsUnsaved: "Noch nicht gespeichert. Tippe auf Speichern, um deine Änderungen zu behalten, oder auf den Pfeil, um sie zu verwerfen.",
	providerLabel:     "Anbieter",
	providerDesc:      "Welcher Dienst dieses Gespräch ab der nächsten Nachricht beantwortet. Ein Wechsel setzt das Modell auf den Standard des neuen Anbieters. Bisherige Nachrichten bleiben und gehen dem neuen Modell als Verlauf mit.",
	modelLabel:        "Modell",
	modelDesc:         "Das Modell, das ab der nächsten Nachricht antwortet; frühere Antworten bleiben unverändert. Größere Modelle antworten gründlicher, aber langsamer und teurer pro Nachricht; kleinere schneller und günstiger. Reasoning-Modelle denken vor der Antwort und brauchen ein höheres Token-Limit.",
	convTemperatureLabel: "Temperatur",
	convTemperatureDesc:  "Wie weit das Modell vom naheliegendsten Wortlaut abweicht. Niedrig (0–0,3): sachlich und wiederholbar — dieselbe Frage ergibt fast dieselbe Antwort; gut für Zusammenfassungen, Fakten, Code. Hoch (0,7–1): abwechslungsreicher und kreativer, aber weniger vorhersehbar; gut für Brainstorming und Entwürfe. Hat keinen Einfluss auf Länge oder Kosten.",
	convMaxTokensLabel:   "Token-Limit",
	convMaxTokensDesc:    "Obergrenze für die Länge einer einzelnen Antwort (grob 3–4 Zeichen pro Token; 4.000 Token ≈ 5–6 Seiten Text). Erreicht eine Antwort das Limit, bricht sie mitten im Satz ab. Höher: lange Texte und Notizen kommen vollständig an — bezahlt wird nur, was tatsächlich geschrieben wird. Niedriger: kappt ausufernde Antworten und deckelt die Kosten pro Nachricht. Bei Reasoning-Modellen zählt das Nachdenken mit — ein zu niedriges Limit ergibt dort eine abgebrochene oder leere Antwort. Leer: Standard des Modells.",
	convEffortLabel:   "Effort",
	convEffortDesc:    "Wie viel das Modell nachdenkt, bevor es antwortet. Niedrig: schnellste und günstigste Antwort — für einfache Fragen und Umformulierungen. Hoch: gründlicher bei Analyse, Planung und mehrschrittigen Aufgaben, dafür spürbar langsamer und teurer; das Nachdenken zählt gegen das Token-Limit. Standard übernimmt die Plugin-Einstellung. Gilt nur für Modelle, die Effort unterstützen.",
};

export default conversationSettingsDe;
