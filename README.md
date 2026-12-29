# Tanie działki

Aplikacja na Androida (8.0+), która raz dziennie zbiera tanie działki w okolicy
Kołobrzegu, Koszalina i Dygowa i powiadamia o nowych.

- **Działki**: ogłoszenia z Adresowo oraz CenaDziałki (OLX, Otodom, Morizon, Nieruchomości-online), od najtańszych.
- **Ulubione**: zapisane działki; gdy któraś zniknie z listy, dostaje oznaczenie „ZNIKNĘŁA”.
- **KOWR**: nadchodzące przetargi na sprzedaż (terminy z Parselo).
- Filtry: cena, odległość, powierzchnia, „bez ROD”. Domyślnie do 30 tys. zł, do 40 km, bez ROD.

Oferta znika z listy, gdy przy odświeżeniu nie ma jej już na portalu. Jeśli strona nie działa,
jej poprzednie oferty zostają najwyżej 3 dni.

## Budowa

    ./gradlew :app:assembleRelease          # APK w app/build/outputs/apk/release/
    ./gradlew :core:test :app:testDebugUnitTest
    ./gradlew -PcoreOnly :core:liveCheck    # sprawdza prawdziwe strony, nie wymaga Android SDK

APK jest podpisywany lokalnym kluczem debug. Wersja zbudowana na innym komputerze ma inny podpis,
więc przed jej instalacją trzeba odinstalować poprzednią.

Kod odczytu stron jest w `core/…/Parsers.kt`. Gdy portal zmieni układ, aplikacja pokaże
„nie działa stron: N”, a `liveCheck` wskaże, która strona zawiodła.
