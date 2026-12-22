// A made-up collection for the layout previews (?sample), so they can be seen full.
// Store loads it under its own key; it never mixes with the real collection.
var SampleCollection = (function () {
  // Simple drawings, so no real part pictures are needed.
  var SHAPES = {
    brick: '<rect x="14" y="16" width="12" height="8"/><rect x="34" y="16" width="12" height="8"/><rect x="8" y="23" width="44" height="24" rx="2"/>',
    plate: '<rect x="14" y="22" width="12" height="7"/><rect x="34" y="22" width="12" height="7"/><rect x="8" y="28" width="44" height="10" rx="2"/>',
    tile: '<rect x="8" y="26" width="44" height="10" rx="1"/>',
    slope: '<rect x="32" y="13" width="12" height="7"/><path d="M8 46V40L28 19H48V46Z"/>',
    wheel: '<circle cx="30" cy="30" r="20"/><circle cx="30" cy="30" r="9" fill="#fff"/>',
    round: '<rect x="23" y="13" width="14" height="8"/><rect x="16" y="20" width="28" height="26" rx="4"/>'
  };
  var COLORS = {
    Red: [4, "C91A09"], Blue: [1, "0055BF"], White: [15, "FFFFFF"], Yellow: [14, "F2CD37"], Black: [0, "05131D"], Green: [2, "237841"],
    Orange: [25, "FE8A18"], Tan: [19, "E4CD9E"], "Light Bluish Gray": [71, "A0A5A9"], "Dark Bluish Gray": [72, "6C6E68"],
    "Reddish Brown": [70, "582A12"], "Bright Green": [10, "4B9F4A"], "Trans-Clear": [47, "FCFCFC"], "Trans-Red": [36, "C91A09"]
  };
  // number, name, shape, color, how many, where: a bin's letter, or a complete set's number
  var PARTS = [
    ["3001", "Brick 2 x 4", "brick", "Red", 146, "A"], ["3001", "Brick 2 x 4", "brick", "Red", 24, "sample-1"], ["3001", "Brick 2 x 4", "brick", "Red", 9, "F"],
    ["3001", "Brick 2 x 4", "brick", "Blue", 88, "A"], ["3001", "Brick 2 x 4", "brick", "Yellow", 63, "A"], ["3003", "Brick 2 x 2", "brick", "White", 112, "A"],
    ["3003", "Brick 2 x 2", "brick", "Black", 41, "A"], ["3004", "Brick 1 x 2", "brick", "Light Bluish Gray", 205, "A"],
    ["3004", "Brick 1 x 2", "brick", "Light Bluish Gray", 96, "sample-1"], ["3010", "Brick 1 x 4", "brick", "Tan", 37, "A"],
    ["3023", "Plate 1 x 2", "plate", "Light Bluish Gray", 320, "B"], ["3023", "Plate 1 x 2", "plate", "Light Bluish Gray", 35, "sample-1"],
    ["3023", "Plate 1 x 2", "plate", "Light Bluish Gray", 18, "sample-2"], ["3020", "Plate 2 x 4", "plate", "Green", 58, "B"],
    ["3710", "Plate 1 x 4", "plate", "Orange", 45, "B"], ["3795", "Plate 2 x 6", "plate", "Blue", 26, "B"], ["3024", "Plate 1 x 1", "plate", "Trans-Red", 72, "B"],
    ["3040b", "Slope 45° 2 x 1", "slope", "Dark Bluish Gray", 84, "C"], ["3040b", "Slope 45° 2 x 1", "slope", "Red", 51, "C"],
    ["3040b", "Slope 45° 2 x 1", "slope", "Dark Bluish Gray", 60, "sample-1"], ["3037", "Slope 45° 2 x 4", "slope", "Blue", 22, "C"],
    ["3069b", "Tile 1 x 2 with Groove", "tile", "Black", 97, "C"], ["2431", "Tile 1 x 4", "tile", "White", 40, "C"],
    ["4624", "Wheel 8mm D. x 6mm", "wheel", "Light Bluish Gray", 34, "D"], ["3641", "Tire 15mm D. x 6mm Offset Tread Small", "wheel", "Black", 31, "D"],
    ["3641", "Tire 15mm D. x 6mm Offset Tread Small", "wheel", "Black", 4, "sample-2"], ["3062b", "Brick Round 1 x 1 Open Stud", "round", "Reddish Brown", 66, "E"],
    ["3062b", "Brick Round 1 x 1 Open Stud", "round", "Bright Green", 29, "E"], ["3062b", "Brick Round 1 x 1 Open Stud", "round", "Trans-Clear", 19, "E"],
    ["3004", "Brick 1 x 2", "brick", "Red", 400, "F"], ["3020", "Plate 2 x 4", "plate", "Black", 53, ""]
  ];
  var LOCATIONS = [["A", "Bin A", "Bricks"], ["B", "Bin B", "Plates"], ["C", "Bin C", "Slopes and tiles"], ["D", "Bin D", "Wheels and tires"],
    ["E", "Drawer 1", "Round pieces"], ["F", "Garage box", "Still to sort"], ["G", "Living room shelf", "Built sets"]];

  function picture(shape, rgb) {
    return "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><g fill="#' + rgb +
      '" stroke="#555">' + SHAPES[shape] + "</g></svg>");
  }
  return {
    version: 1,
    locations: LOCATIONS.map(function (l) { return { id: l[0], name: l[1], purpose: l[2] }; }),
    sets: [
      { id: "S1", setNumber: "sample-1", name: "Sample Castle", year: 1984, numParts: 215, status: "complete", locationID: "G" },
      { id: "S2", setNumber: "sample-2", name: "Sample Race Car", year: 1996, numParts: 22, status: "complete", locationID: "G" }
    ],
    holdings: PARTS.map(function (p, i) {
      var c = COLORS[p[3]], inSet = p[5].indexOf("sample-") === 0;
      return { id: "sample-part-" + i, partNumber: p[0], partName: p[1], colorID: c[0], colorName: p[3], colorRGB: c[1], imageURL: picture(p[2], c[1]),
        quantity: p[4], isEstimate: p[4] === 400, source: inSet ? p[5] : "loose", locationID: inSet ? null : p[5] || null };
    })
  };
})();
