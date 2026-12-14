import { expect, it } from "vitest";
import { isAbout } from "../placePhoto";

const at = { lat: 40.4179, lng: -3.7143 };
const near = [{ lat: 40.418, lon: -3.714 }];

it("takes an article for the place's only near it and with its name", () => {
  expect(isAbout({ title: "Palacio Real de Madrid", coordinates: near }, "Palacio Real", at)).toBe(true);
  expect(isAbout({ title: "Museo del Prado", coordinates: near }, "Museo Nacional del Prado", at)).toBe(true);
  expect(isAbout({ title: "Catedral de la Almudena", coordinates: near }, "Catedral de la Almudena, Madrid", at)).toBe(true);
  expect(isAbout({ title: "Casa de la Villa", coordinates: near }, "Casa Lucio", at)).toBe(false);
  expect(isAbout({ title: "Palacio Real", coordinates: [{ lat: 59.9, lon: 10.7 }] }, "Palacio Real", at)).toBe(false);
  expect(isAbout({ title: "Palacio Real" }, "Palacio Real", at)).toBe(false);
});
