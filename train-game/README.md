# Garden State Engineer

Open `index.html` in Safari or Chrome. It needs an internet connection for the 3D library and fonts, and `montclair-data.js` beside it.

## Montclair-Boonton surroundings

`montclair-data.js` holds the real curves, terrain, buildings, streets, water, land cover and crossings along the line, at true scale. Some miles between stations are left out (the `W` list in `map-tools/build.py`). If the file is missing, the line falls back to generic scenery.

Sources: map data © OpenStreetMap contributors (ODbL) and the Overture Maps Foundation, release 2026-12-16. Elevation comes from the public Terrain Tiles dataset (USGS and others).

The seven Montclair stations and the Genuine Grow building at 154 Pine Street are modelled by hand in `index.html` (`MS`, `montStation`, `landmarks`) from mapped outlines plus published descriptions.

What is approximate: building colours and styles, tree positions, platform heights, speed limits (worked out from curvature), signals, and double track throughout.

To rebuild, run the scripts in `map-tools`: `fetch.py` for each layer, then `path.py`, `cross.py`, `feat.py` (substations, transmission towers, walls, fences, brooks), `build.py`. The proxy and output paths in them are from the machine they were written on.

## Trains

`SETS` in `index.html` lists each line's equipment, `LOCOS` and `CARSET` the types: ALP-46A, ALP-45DP and PL42AC locomotives; MultiLevel, Multilevel III, Comet V and Arrow III cars. Sizes, fleet numbers and the Hoboken-Summit train follow published sources. Paint details, window layout and which individual cars run together are approximations.

## Direction

The world is laid out once, outbound. `inb` flips the direction of travel: `TW`, `WT`, `PT` and `tl` turn distance along the trip into world positions, and `travel()` builds the stops, signals, limits and warning points for that direction. Inbound trains use the other track and run cab car first.

## Matching the real line

Track, poles, trees and crossings on the Montclair line follow street-level photos:
leaf-card trees, wood ties, single poles with bracket arms (`photoSpots`, `tree`,
`crown` in `index.html`). `photoSpots` holds the details for Walnut Street, Grove
Street, Fullerton Avenue, both ends of Upper Montclair, and Anderson Park. The photos
themselves are not stored here.

## Cabs

`CABS` lists the cab for each type (ALP-46A, ALP-45DP, PL42AC, MultiLevel and Comet V
cab cars): colours, which screens it has and where they sit. `buildCab` makes the
model, `cabScreens` draws the live instruments and `cabMove` moves the handles and
wipers. No drawings of the real desks were available, so the layouts are approximate.
