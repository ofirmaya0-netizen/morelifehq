// Bottle menus that come with HQ, picked by venue name like the floor plans in plans.mjs. HQ → event → Masalar →
// Şişe ön siparişi offers the matching one with one button; after that the event's menu is edited there like any other.
// Alice: the bottle rows of the venue's POS price list "25.10 ALİCE GÜNCEL ZAM" (column ZAMLI FİYAT, TRY). Ids are the
// POS numbers, so loading the list again keeps what tables already chose. Wine is left out: it has no new price there.
// Only hard liquor counts towards a table's minimum: champagne and liqueurs can be ordered ahead too, as extras.
// planMins: tables of the Alice plan (plans.mjs) that start elsewhere than their area, per way of counting the minimum:
// by spend (TRY) Konsol 70,000 and Sedir Son / Sedir 1 85,000; by bottles Sedir Son and Sedir 1 at 4, Konsol at 3.
// planBack: tables of the plan that are backstage whatever the reservation says: Back 1–5 and the two Paris tables.
const row = (cat, list, extra) => list.map(([n, name, price]) => ({ id: 'p' + n, name, cat, price, ...(extra ? { extra: true } : {}) }));
const ALICE = [
  ...row('Vodka', [[7029008, 'Belvedere', 22000], [7029007, 'Belvedere Lake Bartężek', 22000], [7029005, 'Belvedere 10', 66000], [7029013, 'Grey Goose', 22000], [7029014, 'Grey Goose Altius', 34000], [7029003, 'Beluga', 22000], [7029004, 'Beluga Transatlantic', 31000], [7029001, 'Beluga Allure', 35000], [7029002, 'Beluga Gold Line', 55000], [7029012, 'Tito’s', 23000], [7029009, 'Haku', 23000], [7029010, 'Kaufmann', 30000], [7029011, 'Ketel One', 19000]]),
  ...row('Tequila', [[7017012, 'Don Julio', 23000], [7017011, 'Don Julio Reposado', 22000], [7017015, 'Don Julio Rosado', 45000], [7017010, 'Don Julio 1942', 76000], [7017013, 'Don Julio 1942 Magnum', 163000], [7017014, 'Reserva de la Familia', 82500], [7017007, 'Casamigos Blanco', 23500], [7017009, 'Casamigos Reposado', 29000], [7017006, 'Casamigos Añejo', 30000], [7017008, 'Casamigos Mezcal', 28500], [7017004, 'Clase Azul Plata', 43000], [7017005, 'Clase Azul Reposado', 86000], [7017003, 'Clase Azul Gold', 91000], [7017002, 'Clase Azul Durango', 108000], [7017001, 'Clase Azul Añejo', 190000]]),
  ...row('Gin', [[7003006, 'Tanqueray', 16500], [7003005, 'Tanqueray No. Ten', 20000], [7003001, 'Hendrick’s', 21000], [7003002, 'Monkey 47', 20000], [7003004, 'Roku', 20000], [7003003, 'Seventy One', 79500]]),
  ...row('Champagne', [[7014006, 'Moët & Chandon', 14750], [7014007, 'Moët Ice', 17500], [7014008, 'Moët Rosé', 17500], [7014011, 'Veuve Clicquot', 18500], [7014004, 'Dom Pérignon', 62000], [7014005, 'Dom Pérignon Rosé', 75000], [7014010, 'Louis Roederer Cristal', 75000], [7014014, 'Serena Prosecco', 8000], [7014013, 'Piccini', 6000]], true),
  ...row('Whisky', [[7026001, 'Johnnie Walker Black Label', 20000], [7026006, 'Johnnie Walker Double Black', 21500], [7026002, 'Johnnie Walker Blue Label', 71500], [7026003, 'Chivas Regal 12', 23000], [7026004, 'Chivas Regal 18', 30000], [7026005, 'Chivas Regal 25', 93500], [7026011, 'Royal Salute', 60500], [7026008, 'Jack Daniel’s', 20000], [7026007, 'Gentleman Jack', 21500], [7026009, 'Jameson', 20000], [7026010, 'Jim Beam', 19000], [7026012, 'Woodford Reserve', 23000]]),
  ...row('Malt', [[7023005, 'Macallan 12', 30000], [7023006, 'Macallan 15', 35000], [7023007, 'Macallan 18', 82500], [7023002, 'Glenlivet 12', 21500], [7023001, 'Aberlour 12', 21500], [7023004, 'Lagavulin 12', 30000], [7023008, 'Talisker', 21500], [7023003, 'Hibiki', 44000]]),
  ...row('Rum & Cognac', [[7010001, 'Zacapa', 23000], [7010002, 'Hennessy VS', 20000], [7010004, 'Rémy Martin VSOP', 27500], [7010003, 'Martell XO', 64000]]),
  ...row('Liqueur', [[7009001, 'Jägermeister', 19000], [7009004, 'Skinos Mastiha', 19000], [7009002, 'St-Germain', 16500], [7009003, 'Limoncello', 16500], [7009005, 'Sambuca', 16500]], true)
];
export const MENUS = [
  { match: /alice/, name: 'Alice · 25.10 zamlı fiyat listesi', currency: 'TRY', items: ALICE, planMins: { spend: { 'sedir-son': 85000, 'sedir-1': 85000, konsol: 70000 }, bottles: { 'sedir-son': 4, 'sedir-1': 4, konsol: 3 } }, planBack: ['back-1', 'back-2', 'back-3', 'back-4', 'back-5', 'paris', 'paris-2'], mixers: ['Tonic', 'Soda', 'Grapefruit juice', 'Orange juice', 'Lime juice', 'Passion mix', 'Kuzu mix'] }
];
