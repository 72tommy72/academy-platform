# Cover images

Every file in this folder is a photo from Pexels, used under the
[Pexels License](https://www.pexels.com/license/): free for commercial and non-commercial use,
no attribution required, not for sale unmodified, and not to imply that the people or brands in a
photo endorse this product.

**No photo shows a face.** They are screens, desks, paper, books, calculators and hands holding a
phone: category imagery only, so nothing here can be read as an instructor or a student.

They are stored locally so the app needs no external image URL and no API key. The frontend uses
them as course covers only when the course has no uploaded thumbnail of its own.

## How a cover is chosen

`src/components/CourseCard.tsx` maps a course's category name (Arabic or English) to one of the
sets below, then picks inside that set. `assignCovers()` runs once per screen and keeps a used-file
list, so no two cards on the same page share a photo while unused photos remain. A course with its
own uploaded thumbnail always keeps it.

| Set | Files |
| --- | --- |
| web development / programming | `web-01` … `web-08` |
| data science | `data-01` … `data-05` |
| design | `design-01` … `design-06` |
| marketing | `marketing-01`, `marketing-02`, `marketing-03` |
| business & finance | `business-01`, `business-02`, `business-03` |
| mobile development | `mobile-01`, `mobile-02`, `mobile-03` |
| languages | `lang-01` … `lang-04` |
| fallback (no category match) | `general-01`, `general-02` |

## Sources

| File | Pexels photo | Title | Source page |
| --- | --- | --- | --- |
| `web-01.jpg` | 10845119 | Close-up of Code on a Screen | https://www.pexels.com/photo/close-up-of-code-on-a-screen-10845119/ |
| `web-02.jpg` | 4164418 | Black Screen With Code | https://www.pexels.com/photo/black-screen-with-code-4164418/ |
| `web-03.jpg` | 6424585 | Computer Program on the Monitor | https://www.pexels.com/photo/computer-program-on-the-monitor-6424585/ |
| `data-01.jpg` | 6770610 | Multiple Graphs on a Laptop Screen | https://www.pexels.com/photo/multiple-graphs-on-a-laptop-screen-6770610/ |
| `data-02.jpg` | 5466250 | Statistics Displayed on a Monitor | https://www.pexels.com/photo/statistics-displayed-on-a-monitor-5466250/ |
| `data-03.jpg` | 38358503 | Stock Market Trading Analysis on Screen | https://www.pexels.com/photo/stock-market-trading-analysis-on-screen-38358503/ |
| `design-01.jpg` | 196646 | Blue Pen Beside Black Smartphone on White Paper | https://www.pexels.com/photo/blue-pen-beside-black-smartphone-on-white-paper-196646/ |
| `design-02.jpg` | 196645 | White Printer Paper (wireframe sketches) | https://www.pexels.com/photo/white-printer-paper-196645/ |
| `design-03.jpg` | 6583349 | Colors Palette for Design | https://www.pexels.com/photo/colors-palette-for-design-6583349/ |
| `design-04.jpg` | 6583353 | Swatches of Color Samples on a White Table | https://www.pexels.com/photo/swatches-of-color-samples-on-a-white-table-6583353/ |
| `marketing-01.jpg` | 29509451 | 2025 Agenda Planner with Pen on Desk | https://www.pexels.com/photo/2025-agenda-planner-with-pen-on-desk-29509451/ |
| `marketing-02.jpg` | 28353121 | A Calendar on a Table | https://www.pexels.com/photo/a-black-and-white-calendar-with-a-pen-on-top-28353121/ |
| `marketing-03.jpg` | 760718 | Month Of January Planner | https://www.pexels.com/photo/month-of-january-planner-760718/ |
| `business-01.jpg` | 8296948 | A Calculator and Documents on the Table | https://www.pexels.com/photo/a-calculator-and-documents-on-the-table-8296948/ |
| `business-02.jpg` | 33175669 | Office Desk with Calculator and Financial Report | https://www.pexels.com/photo/office-desk-with-calculator-and-financial-report-33175669/ |
| `business-03.jpg` | 6694543 | Banknotes and Calculator on Table | https://www.pexels.com/photo/banknotes-and-calculator-on-table-6694543/ |
| `mobile-01.jpg` | 36538952 | Modern Smartphone Mockup on Wooden Table | https://www.pexels.com/photo/modern-smartphone-mockup-on-wooden-table-36538952/ |
| `mobile-02.jpg` | 36879705 | Modern Workspace Smartphone Mockup Display | https://www.pexels.com/photo/modern-workspace-smartphone-mockup-display-36879705/ |
| `mobile-03.jpg` | 8533352 | A Smartphone on White Table | https://www.pexels.com/photo/a-smartphone-on-white-table-8533352/ |
| `lang-01.jpg` | 5009158 | Stack of Books | https://www.pexels.com/photo/stack-of-books-5009158/ |
| `lang-02.jpg` | 33352857 | Vintage Hardcover Books Stacked in Library Setting | https://www.pexels.com/photo/vintage-hardcover-books-stacked-in-library-setting-33352857/ |
| `lang-03.jpg` | 34876157 | Bookshelf with Stacked Books in a Library | https://www.pexels.com/photo/bookshelf-with-stacked-books-in-a-library-34876157/ |
| `web-04.jpg` | 14553713 | Code on Screen | https://www.pexels.com/photo/code-on-screen-14553713/ |
| `web-05.jpg` | 136320 | Macbook Pro Close-up Photo | https://www.pexels.com/photo/macbook-pro-close-up-photo-136320/ |
| `web-06.jpg` | 270360 | Turned-on Computer Monitor Displaying Text | https://www.pexels.com/photo/turned-on-computer-monitor-displaying-text-270360/ |
| `web-07.jpg` | 1054397 | Ethernet Cables Plugged on a Server Rack | https://www.pexels.com/photo/ethernet-cables-plugged-on-a-server-rack-1054397/ |
| `web-08.jpg` | 2881229 | Cables Connected on Server | https://www.pexels.com/photo/cables-connected-on-server-2881229/ |
| `data-04.jpg` | 7947754 | A Graph on Printed Paper | https://www.pexels.com/photo/a-graph-on-printed-paper-7947754/ |
| `data-05.jpg` | 7947993 | Pencils on a Document | https://www.pexels.com/photo/pencils-on-a-document-7947993/ |
| `design-05.jpg` | 9421350 | Pantone Color Chart | https://www.pexels.com/photo/pantone-color-chart-9421350/ |
| `design-06.jpg` | 31211171 | Close-up of Vintage Type Setting Letters | https://www.pexels.com/photo/close-up-of-vintage-type-setting-letters-31211171/ |
| `lang-04.jpg` | 6420692 | An Alphabet Letter in Different Calligraphy | https://www.pexels.com/photo/an-alphabet-letter-in-different-calligraphy-6420692/ |
| `general-01.jpg` | 7888648 | Laptop on Desk | https://www.pexels.com/photo/laptop-on-desk-7888648/ |
| `general-02.jpg` | 3747096 | Laptop Computer on Desk | https://www.pexels.com/photo/laptop-computer-on-desk-3747096/ |

Files were downloaded at 1200×675 (16:9) so a cover never has to be upscaled on a 2× phone screen.
