# Productopdracht: van losse overzichten naar één financieel beeld

## Doel

Werk de finance-app door tot één samenhangend hulpmiddel waarmee ik mijn financiële situatie kan begrijpen en mijn uitgaven kan bijsturen. Ik wil niet alleen zien hoeveel geld er na vaste lasten overblijft. Ik wil ook vooraf een realistische inschatting maken van mijn variabele uitgaven, die uitgaven volgen en achteraf zien of mijn inschatting klopte.

De app moet antwoord geven op drie vragen:

1. **Waar sta ik financieel?** Wat zijn mijn inkomsten, vaste verplichtingen, variabele budgetten, uitgaven en beschikbare ruimte?
2. **Hoe gaat het met mijn budgetten?** Hoeveel was begroot, hoeveel is uitgegeven en hoeveel resteert? Waar is het budget overschreden?
3. **Gaat het beter dan voorheen?** Hoe ontwikkelen uitgaven en budgetafwijkingen zich over vergelijkbare perioden?

## Gewenste werking

### Eén financieel overzicht

Vervang het huidige dashboard door een overzicht dat de belangrijkste onderdelen van de financiële situatie samenbrengt:

- inkomsten en vaste lasten;
- begrote variabele uitgaven;
- werkelijke uitgaven en resterende budgetruimte;
- relevante rekeningen en financiële ruimte;
- vergelijking met een eerdere, vergelijkbare periode.

Het eerste scherm moet snel duidelijk maken waar geld naartoe gaat en waar een afwijking aandacht vraagt. Het moet geen volledige transactielijst proberen te tonen.

### Variabele uitgaven budgetteren met potjes

Gebruik potjes als budgetten voor soorten variabele uitgaven. Een potje heeft een begroot bedrag per periode en wordt vergeleken met uitgaven die eraan zijn gekoppeld. De periode kan bijvoorbeeld een week of termijn zijn; de gekozen periode moet consequent worden gebruikt in budget, uitgaven, saldo en vergelijking.

- Uitgaven moeten aan een potje gekoppeld kunnen worden.
- Toon per potje het begrote bedrag, de werkelijke uitgaven, het resterende bedrag en een eventueel tekort.
- Een tekort mag niet verdwijnen doordat het potje op nul staat. Maak zichtbaar dat er meer is uitgegeven dan begroot.
- Ondersteun handmatige correcties of aanvullingen op een potje, zodat de administratie kan laten zien wanneer een budget is verhoogd.
- Gebruik echte uitgavendata om bedragen voor te stellen of inschattingen te verbeteren; presenteer een voorstel niet als een vaststaand budget.
- Richt potjes in voor terugkerende of planbare variabele uitgaven, zoals sociale activiteiten, reizen en kleding.
- Bundel zeldzame, moeilijk afzonderlijk te ramen kosten in een potje voor onvoorziene uitgaven. Maak niet voor elk mogelijk apparaat of incident een apart potje.

Potjes zijn budgetten en geen bankrekeningen. Houd de echte geldstromen en rekeningsaldi apart van de budgetstatus. Bestaande categorieën blijven nuttig om te beschrijven **wat** er is gekocht; een potje beschrijft **uit welk budget** de uitgave komt. Voorkom dubbele telling wanneer een uitgave zowel een categorie als een potje heeft.

Uitjes blijven bruikbare context voor **waarvoor of wanneer** een uitgave is gedaan. Een uitgave aan een uitje moet ook aan het passende budget kunnen bijdragen. Het uitje zelf is dus geen reden om de uitgave buiten de budgetfeedback te houden.

### Netto status en trends

Toon een begrijpelijke positieve of negatieve status op basis van inkomsten, verplichtingen, budgetten en werkelijke uitgaven. Definieer duidelijk welke bedragen in deze status meetellen. Spaargeldrekeningen mogen niet ongemerkt als besteedbaar inkomen of als verbetering van de lopende uitgavenstatus meetellen.

Laat trends zien over vergelijkbare perioden. De vergelijking moet helpen beoordelen of uitgaven en budgetafwijkingen verbeteren, gelijk blijven of verslechteren. Geef voldoende context om te begrijpen wat wordt vergeleken; alleen een losse trendpijl is niet genoeg.

### Duidelijke niveaus van detail

Ontwerp een hiërarchie waarin elk niveau een logisch overzicht geeft en doorklikken meer detail toevoegt:

1. **Financieel overzicht:** samenvatting van de hele situatie en opvallende budgetafwijkingen.
2. **Onderdeeloverzicht:** bijvoorbeeld alle posten, alle budgetten of alle uitgaven.
3. **Detailpagina:** de afzonderlijke post, het potje, de categorie of het uitje, met relevante perioden, bedragen en transacties.

Veelgebruikte informatie moet vanaf het onderdeeloverzicht snel bereikbaar zijn. Bijvoorbeeld: vanuit uitgaven moet je zonder onnodige omwegen de uitgaven binnen een categorie kunnen bekijken.

Pas dit patroon toe op de financiële onderdelen die samen het totaalbeeld vormen. Een detailpagina van een post toont ten minste de betaalmomenten en bedragen per keer, de gekozen periode en het omgerekende maandbedrag waar dat zinvol is.

### Scenario-afhankelijke informatie

Toon onderdelen alleen als ze relevant zijn voor het gekozen scenario. Spaargeld dat alleen in een scenario van toepassing is, mag in een ander scenario niet als inkomstenbron of onderdeel van de dagelijkse financiële status verschijnen. De gebruiker moet relevante details kunnen openen zonder dat irrelevante onderdelen het totaaloverzicht vertroebelen.

## Ontwerp- en domeinregels

- Het geheel moet vaste verplichtingen en variabele uitgaven in dezelfde financiële uitleg plaatsen.
- Houd begrote bedragen, echte uitgaven, rekeningsaldi en spaargeld als verschillende begrippen herkenbaar.
- Leg per getoond totaal uit welke posten meetellen en welke periode het betreft.
- Gebruik dezelfde periodekeuze en telregels op overzichts-, onderdeel- en detailniveau.
- Houd de bestaande betekenis van transacties, categorieën, uitjes, scenario’s en rekeningstanden intact, tenzij een expliciete domeinwijziging nodig is.
- Werk berekeningen uit in de pure finance-logica en laat UI-componenten geen eigen financiële totalen berekenen.
- Werk de README bij wanneer de berekening, UI of API verandert.

## Voorgestelde fasering

Werk dit doel in kleine, reviewbare stappen uit. Begin niet met het vervangen van alle pagina’s tegelijk.

1. **Domein en begrippen:** leg vast hoe budgetten, potjes, uitgaven, aanvullingen, overschrijdingen, perioden en netto status zich tot elkaar verhouden. Breng verschillen met het huidige potjesmodel in kaart.
2. **Budgetfeedback:** maak per potje de begroting tegenover de echte uitgaven en het tekort of restant inzichtelijk. Voeg waar nodig de domeinondersteuning voor handmatige aanvullingen toe.
3. **Overzicht:** bouw het financiële totaaloverzicht op uit bestaande en nieuwe betrouwbare berekeningen.
4. **Navigatie en details:** maak de niveaus overzicht → onderdeel → detail consistent en verminder onnodige stappen naar veelgebruikte informatie.
5. **Trends en verfijning:** voeg vergelijkingen tussen perioden toe en verbeter inschattingen op basis van historische uitgaven.

Elke fase moet zelfstandig bruikbaar zijn en de bestaande betekenis van opgeslagen gegevens behouden. Als een fase migraties of een wijziging in telregels nodig heeft, beschrijf dan expliciet hoe bestaande gegevens worden behandeld.

## Nog te besluiten tijdens uitwerking

Deze punten zijn in de bronnotities nog niet precies vastgelegd. Maak ze expliciet in het ontwerp voordat ze als harde productregel worden geïmplementeerd:

- Welke periode wordt de standaard voor variabele budgetten: week, termijn, maand of een keuze per potje?
- Hoe worden handmatige aanvullingen geregistreerd en hoe beïnvloeden ze de vergelijking tussen begroting en uitgaven?
- Welke precieze formule en periode gebruikt de netto status, en hoe worden transfers tussen eigen rekeningen behandeld?
- Hoe worden bestaande uitgaven en potjes gemapt naar het nieuwe budgetmodel zonder oude uitgaven dubbel te tellen?
- Welke onderdelen horen in de eerste samenvatting en welke pas op doorklikniveau?

## Klaar wanneer

- De app geeft op één plek een samenhangend beeld van vaste verplichtingen, variabele budgetten, echte uitgaven en relevante financiële ruimte.
- Per potje is zichtbaar wat begroot en uitgegeven is en of er ruimte over is of een tekort bestaat.
- Een uitgave kan tegelijk haar bestaande categorie- en uitjecontext behouden en aan een budget bijdragen, zonder dubbele telling.
- Trends vergelijken dezelfde soort perioden en maken duidelijk wat er is verbeterd of verslechterd.
- Spaargeld en scenario-afhankelijke bedragen vertekenen de financiële status van een scenario waarin ze niet van toepassing zijn niet.
- Gebruikers kunnen van totaaloverzicht naar onderdeel en specifiek detail navigeren met een voorspelbare hiërarchie.
- Financiële definities en telregels zijn gedocumenteerd; relevante wijzigingen zijn afgedekt door tests volgens de bestaande projectaanpak.
