/* Main goal × Nutrition phase: which pairs fit together. One table for the training profile (form.js) and the
   trainer's picks (coach-student.js). Based on the form's own hints: building muscle needs enough food, fat loss
   needs eating a little less than you burn, "Build muscle and lose fat" means eating roughly enough to keep your
   weight stable. "Let my trainer decide" fits everything, on either question. */
(function (root) {
  var GOALS = ["Build muscle", "Strength", "Fat loss", "Build muscle and lose fat", "General fitness"];
  var PHASES = ["Bulk", "Cut", "Maintain"];
  var STABLE = "this goal means eating roughly enough to keep your weight stable";
  var FAT = "fat loss needs eating a little less than you burn";
  // goal -> phase -> why the pair does not fit. Anything not listed fits.
  var NO = {
    "Build muscle": { Cut: "building muscle needs enough food, and a cut means eating less than you burn" },
    "Fat loss": { Bulk: FAT, Maintain: FAT },
    "Build muscle and lose fat": { Bulk: STABLE, Cut: STABLE }
  };

  function why(goal, phase) {
    return (NO[goal] && NO[goal][phase]) || "";
  }

  function fits(goal, phase) {
    return !why(goal, phase);
  }

  // Short line for an option that is greyed out because of the other answer.
  function offText(other, goal, phase) {
    var reason = why(goal, phase);
    return reason ? "Doesn’t fit " + other + ": " + reason + "." : "";
  }

  var api = { GOALS: GOALS, PHASES: PHASES, fits: fits, why: why, offText: offText };
  root.MemtoFitGoalFit = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : this);
