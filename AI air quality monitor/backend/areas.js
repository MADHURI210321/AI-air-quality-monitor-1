// Registered places in this project. Add new rooms here before adding devices there.
const areas = [
  { id: "living-room", name: "Living Room", sampleDust: [19, 26, 32] },
  { id: "kitchen", name: "Kitchen", sampleDust: [23, 78, 44] },
  { id: "classroom", name: "Classroom", sampleDust: [21, 34, 27] }
];
const defaultArea = areas[0].id;

function findArea(id) {
  return areas.find(area => area.id === id);
}

function areasInQuestion(question) {
  const words = " " + question.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  return areas.filter(area => words.includes(" " + area.name.toLowerCase() + " "));
}

module.exports = { areas, defaultArea, findArea, areasInQuestion };
