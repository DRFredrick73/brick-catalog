# From a photo to a CSV file

Spread out 10 to 20 pieces on plain paper, studs up and not touching, in daylight, and take the photo from straight above. Give Claude the photo with the text below, then upload the file it makes with **Add part**, **Batch** ticked. The app compares the Name column with what each part number really is.

---

This photo shows LEGO pieces laid out so that none of them overlap. Please list them so I can upload the list to my catalog as a CSV file.

Make a CSV file with exactly these columns:
Part,Color,Quantity,Name,Unsure

- Part: the part number Rebrickable uses, like 3001 for a 2 x 4 brick.
- Color: the color name Rebrickable uses, such as White, Black, Red, Blue, Yellow, Green, Tan, Dark Tan, Orange, Lime, Bright Green, Dark Green, Sand Green, Olive Green, Dark Red, Dark Blue, Medium Blue, Bright Light Blue, Sand Blue, Medium Azure, Dark Azure, Reddish Brown, Brown, Dark Brown, Medium Nougat, Light Bluish Gray, Dark Bluish Gray, Light Gray, Dark Gray, Dark Purple, Magenta, Bright Pink, Trans-Clear, Trans-Red or Trans-Light Blue. Light Gray, Dark Gray and Brown are the older, yellower shades.
- Quantity: how many of that part in that color are in the photo.
- Name: what you see, with its size in studs, like Plate 2 x 4. Count the studs in the photo for this. Don't copy it from memory of the part number.
- Unsure: leave it empty when you're sure. Otherwise say in a few words what I should check, like "could be 3 studs long" or "dark gray or black". Don't use commas in it.

Use one row for each part and color. Work through the photo in rows from the top left, and count each kind twice. Include a piece even if you can't tell its number: leave Part empty and describe it in Name. Don't guess at pieces you can't see. Also tell me the total number of pieces you counted.
