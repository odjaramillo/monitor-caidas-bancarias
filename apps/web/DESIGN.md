# Design

The look is "tubería de pago" (payment pipe): a soft fintech counter. A warm light ground, one teal
brand colour and a pastel surface for each level. Every payment is a pipe between two bank bubbles.
This file comes from the shipped CSS: `src/app.css` holds the tokens, and each component in
`src/lib/components` owns the rest. When the CSS changes, change this file in the same commit.
The product rules are in `PRODUCT.md`.

## Principles

- The phone at the counter comes first. The desktop and the projector scale up from it.
- A level is never colour alone. It is a label, a shape and a fill (see Level marks).
- The screen counts people who report. It never says that a payment arrived or failed, and it never
  says that a bank is down (R4). The only sentences about pairs are the ones of the API.
- Everything on screen is real data. The screen has no simulated counters and no demo switches.
- A stale status looks stale: an orange note says so, and the content is grey, hatched and still
  (see Stale state).

## Palette

| Token          | Hex       | Use                                                                  |
| -------------- | --------- | -------------------------------------------------------------------- |
| `--ground`     | `#fbf4e9` | The page. A soft teal glow sits in the top right corner (`#e6f3ea`). |
| `--sunk`       | `#f2e8d8` | Quiet rows, the segmented control, a disabled button                 |
| `--card`       | `#ffffff` | Cards, sheets, bubbles                                               |
| `--ink`        | `#1b2724` | Text, the focus ring. 14.1:1 on the ground                           |
| `--ink-2`      | `#4b5a56` | Secondary text. 6.6:1 on the ground, 6.0:1 on `--sunk`               |
| `--line`       | `#e2d4bc` | Decorative lines and swatches. Never the only edge of a control      |
| `--dash`       | `#bbaa8d` | Dashed outlines of things that wait (empty bubble, disabled button)  |
| `--edge`       | `#8c7b5a` | The border of a control: 4.1:1 on white, 3.8:1 on the ground         |
| `--brand`      | `#0d6b63` | The main action, links, checks. White on it is 6.4:1                 |
| `--brand-d`    | `#0a524c` | Hover of the main action, column codes. 8.3:1 on the ground          |
| `--brand-soft` | `#d5efe9` | The chosen bank, the chosen problem, the selection colour            |
| `--stale`      | `#f28c28` | The old-status note. `--ink` text on it is 6.3:1                     |

The logo also uses marigold `#ffd25e` for its small bar. It is used nowhere else.

### Levels

Each level has a pastel surface (`bg`), a dark text (`fg`) and a mark. The three tokens of the
active level are in `--bg`, `--fg` and `--mark` (classes `lv-normal`, `lv-posibles_problemas`
and `lv-muchos_reportes`). Text on the surface holds 8.0:1 or more.

| Level                | `bg`      | `fg`      | `mark`    | Label              |
| -------------------- | --------- | --------- | --------- | ------------------ |
| `normal`             | `#e2f1eb` | `#0b4a44` | `#0d6b63` | Normal             |
| `posibles_problemas` | `#ffedb0` | `#5a3e00` | `#9a6700` | Posibles problemas |
| `muchos_reportes`    | `#ffd9cf` | `#7a1c0c` | `#b8301a` | Muchos reportes    |

White text on a mark (the level chip) holds 4.9:1 on the amber mark and 6.0:1 on the red mark. A
mark on its own surface holds 4.1:1 or more, above the 3:1 of non-text contrast.

## Typography

One family, from the same origin: **Ubuntu derivative Monitor**, a Latin subset of Ubuntu in one
variable WOFF2 file (25 KB, weights 400 to 800, `font-display: swap`). The file and its licence are
in `src/lib/assets/fonts`. The fallback is `'Trebuchet MS', system-ui, sans-serif`.

Weights: 800 for names, counts and actions; 700 for labels and headings; 600 and 500 for notes;
400 for body text. The body is 16 px on a 1.45 line. Headings and counts tighten their letter
spacing (`-0.01em` to `-0.025em`).

| Size (px) | Use                                                                                                   |
| --------- | ----------------------------------------------------------------------------------------------------- |
| 12        | Matrix codes, the names under the bubbles of the report preview                                       |
| 13        | Level text inside the segmented control, the legend, the matrix numbers                               |
| 14        | Level chip, notes, the line that explains the matrix                                                  |
| 15        | Hints, the freshness sub-line, soft buttons                                                           |
| 16        | Body text, form tiles                                                                                 |
| 17 to 19  | Main action, row names, the questions of the form (19)                                                |
| 20 to 24  | Pair names, sentences of the API (24 on the customer sheet), section titles (22)                      |
| 28 to 32  | The bank name in "Tu banco", the thank-you, the title on a wide screen (32)                           |
| 36 to 56  | The count of a pair (56 on a `muchos_reportes` card, 36 on `posibles_problemas`, 40 on the open pair) |
| 88        | The count on the customer sheet                                                                       |

From 1600 px of width (`100rem`) the root size is 125%. Every size is in `rem`, so the whole
screen grows for a projector.

## Layout and spacing

- The page column is `--page: 75rem`, centred, with `1rem` of side padding.
- On a phone the order is: header, freshness pill, "Tu banco", "Con reportes ahora", the matrix.
  From 1000 px of width "Tu banco" and "Con reportes ahora" sit side by side, and the matrix is
  below them. The report form has its title and its preview on the left and the questions on the
  right.
- Gaps follow a 4 px base: 4, 8, 12, 16, 20, 24 and 32 px. Sections are 32 px apart.
- Radii: 99 px for buttons and chips, 28 px for cards, 24 px for pair cards and tiles, 20 px for
  fields, 14 px for matrix row codes, 12 px for matrix cells, 50% for bubbles.
- Shadows are warm and soft: `--shadow-1` for small surfaces, `--shadow-2` for cards and sheets.
- Targets: 44 px high or more. The matrix cells are read only on a phone; the row and column codes
  are the controls. A row code is 44 × 44 px. Column codes are 44 px high and about 30 px wide at
  390 px of width, and 24 px wide at 320 px.
- Nothing scrolls sideways from 320 px up (a browser test checks it).

## Components

### Shell

- **Logo.** A teal rounded square with two white bubbles and the marigold bar between them: a pipe.
  It stands next to the title.
- **Skip link.** "Saltar al contenido", the first stop of the keyboard.
- **Freshness pill.** A white pill with a clock-arrows icon, "Actualizado hace …" and the window
  ("Datos de los últimos 15 minutos"). It comes from the real `updatedAt` of the API.
- **Dock.** "Reportar un problema" is a teal pill fixed to the bottom of the screen, with a round
  white puck on the right.
- **Buttons.** `.btn` is the main action: teal, 56 px high, white text 800. `.btn-soft` is the
  second action: white with a 2 px `--edge` border, 44 px high. A disabled `.btn` turns sand and
  gets a dashed outline.

### Status screen

- **Bank bubble.** A circle with the three-letter code (`BAN`, `MER`). The line takes the mark of
  its level. An empty bubble (no bank yet) is dashed and shows "?".
- **Pipe.** The level as a form: see Level marks.
- **Level chip.** A pill in the mark colour, with the level icon and its label, in white text.
- **Pair card.** A card in the surface of its level: the chip, the count with "personas", the
  names `Origen → Destino`, two bubbles with the pipe, and the exact sentence of the API. The
  border is 2 px in the mark colour. `posibles_problemas` is dashed and slimmer, with a smaller
  count, so a 3 does not shout like a 23. The open pair of "Tu banco" has a 1 px border when it is
  `normal`. A pair with no reports adds one line: "Sin reportes no significa que el pago haya
  llegado."
- **Tu banco.** A white panel: the bank and "Cambiar", a segmented control with Entrada and Salida
  (each shows the worst level of its pairs, with icon and text), a summary line, and one row per
  other bank. A quiet row is one line with "Normal". A row with reports shows its level and its
  count. A tap opens that pair in place as a pair card with "Reportar este par" and "Mostrar al
  cliente".
- **Bank sheet.** A bottom sheet with the ten banks as links to `?banco=`. The chosen bank has a
  check. The sheet slides up in 0.32 s.
- **Customer sheet.** A full screen in the surface of the level: the pair, the chip, the count in
  88 px and the exact sentence in 24 px, for the person on the other side of the counter.
- **Pair matrix.** Ten rows and ten columns of three-letter codes. A cell is a dot (no reports), a
  dashed outline with the number (`posibles_problemas`) or a solid fill with the number
  (`muchos_reportes`). The chosen row and column are tinted with `--brand-soft`. The open pair has
  a dark ring. The diagonal (the same bank) is sand.
- **Loading.** A message, a hint and a skeleton of two bubbles and a pipe. **Error and computing.**
  A white card with a dark icon puck, the message and "Reintentar".

### Stale state

After 3 minutes without a fresh answer (`freshness.ts`) the screen looks old: the pill has a dashed
border and a crossed-clock icon; an orange note (`--stale`, with `--ink` text) says what happened
and offers "Actualizar ahora"; the content turns grey with a diagonal hatch and grey borders; the
coins on the pipes disappear; and the dock turns dark.

### Report form

- **Preview.** A white card with two bubbles, their bank names, a pipe and a round swap button. The
  pipe is empty (no coin) until both banks are chosen.
- **Steps.** Three numbered questions. The number turns into a teal check when the question has an
  answer.
- **Fields.** A 60 px select with a 2 px `--edge` border and a chevron.
- **Tiles.** Four problems in a 2 × 2 grid: an icon, the text and, when chosen, a teal check and a
  `--brand-soft` fill.
- **Send dock.** Sticks to the bottom on a phone. It holds the line that says what is missing
  ("Falta elegir …"), the rule of one report per device, pair and 15 minutes, and the send
  button. On a wide screen it is part of the column.
- **Sent.** A large teal check, "Gracias, recibimos tu reporte.", the pair and the problem, and two
  actions.

## Level marks

Level is text, shape and fill together, in every place it appears.

| Level                | Icon           | Pipe                                 | Matrix cell             | Card border |
| -------------------- | -------------- | ------------------------------------ | ----------------------- | ----------- |
| `normal`             | circle + check | One whole pipe, in teal              | A dot                   | None        |
| `posibles_problemas` | triangle       | A pipe of four dashes, in amber      | Dashed outline + number | Dashed 2 px |
| `muchos_reportes`    | filled hexagon | A pipe cut in two, a hexagon between | Solid fill + number     | Solid 2 px  |

## Motion

- The coin on a pipe is a 0.5 rem dot that runs along it: 2.4 s in `normal`, 6 s in
  `posibles_problemas`, and in `muchos_reportes` it stops before the cut and fades (3.6 s). It
  decorates the pipe and says nothing about a real payment. It uses container query units, so it
  fits every pipe length.
- The loading skeleton shimmers (1.8 s). The spinner of "Enviando…" turns (0.8 s). The bank sheet
  slides up (0.32 s, `--ease`). Buttons scale to 97% when pressed.
- `prefers-reduced-motion: reduce` removes every animation and transition, and hides the coin. The
  shapes of the pipes stay.
- There is no countdown for the next refresh: the page asks again every 30 seconds, and a clock
  that counts down would be a decoration with no data behind it.

## Accessibility

- Text holds 4.5:1 or more. Borders of controls hold 3:1 or more (`--edge`).
- Focus is a 3 px `--ink` outline with a 3 px offset, on every control.
- The segmented control is a radio group; the bank sheet and the customer sheet are `<dialog>`
  elements with a close button and Escape.
- The round codes are `aria-hidden`. Every bank also has its name in text.
- A count on a row has a hidden text with the number of people ("3 personas").
