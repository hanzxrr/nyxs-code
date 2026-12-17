---
name: nyxs-crear-tema
description: "Crear o ajustar temas ilustrados integrados en Nyxs, como Cerezos de Medianoche, Eclipse de Plata o Tinta y Arce. Usar para fondos, paletas, partículas y tarjetas de Ajustes › Apariencia en src/themes/. Excluye los temas de una sola sesión y los cambios de color sin ilustración."
---

# Crear un tema ilustrado de Nyxs

Trabaja desde la raíz de Nyxs. Abre `src/themes/index.ts` y la miniatura del ejemplo más cercano. El objetivo es que el dibujo enmarque el chat y se reconozca incluso con un panel lateral abierto.

## 1. Elige el encuadre

- **Panorama con dos focos.** Para otra escena como Eclipse de Plata, Santuario de Oro o Cerezos de Medianoche, reutiliza `src/themes/nocturnos/`. Mira los JPG juntos. Cambia la historia, la silueta y el movimiento según el motivo.
- **Un protagonista lateral.** Sigue `src/themes/luna-carmesi/`. Sitúa el sujeto en el margen derecho, ajusta la posición según la altura y desvanece el borde interior con una máscara. Aquí basta con las brasas del fondo.
- **Paisaje por capas.** Sigue `src/themes/tinta-y-arce/` para un tema claro o cuando necesites recolocar cada extremo por separado. El valle cubre el panel y dos recortes del primer plano se adaptan a los márgenes.

Parte de la imagen aportada o crea una ilustración original. Para un panorama, adapta esta indicación al motivo pedido.

> Ilustración panorámica 16:9 de un lago boreal al anochecer. A la izquierda, una aurora verde reflejada en el agua. A la derecha, un faro entre pinos con una pequeña luz ámbar. Concentra el detalle en los dos extremos, algo separado del borde para admitir recortes. Deja el centro oscuro, con niebla suave, poco contraste y horizonte continuo. Sin texto, logotipos, marcos ni interfaz.

Guarda el fondo en WebP y una miniatura JPG del mismo arte junto al tema. Los nocturnos usan 1672 × 941 y 480 × 270 px respectivamente. Comprueba el recorte de la tarjeta con `object-cover`. Reserva el fondo grande para el CSS del componente de carga diferida.

## 2. Integra la escena y la paleta

Ejemplo para añadir **Lago Boreal** a la familia de nocturnos. Sustituye estos nombres y valores por los de la escena real.

1. En `src/themes/nocturnos/themes.ts`, toma `cherryTheme` como base. Usa `nightTheme("lago-boreal", "Lago Boreal", "nord", colors)`. Elige tres superficies de profundidad creciente, texto principal, secundario y atenuado, y un acento tomado del dibujo que destaque sobre las superficies.
2. En `NightBackdrop.tsx`, exporta `BorealBackdrop` siguiendo `CherryBackdrop`, con las clases `night-scene night-boreal` y un solo `NightParticles` dentro.
3. En `night.css`, configura la variante. Ajusta el zoom mirando el panel estrecho. Reutiliza un movimiento si encaja o define uno con nombre propio.

```css
#root:has(.night-boreal) {
  --night-art: url("./boreal.webp");
  --night-zoom: 106%;
  --night-spark: #9ae6cb;
  --night-motion: silver-drift;
}
```

4. En `src/themes/index.ts`, añade el identificador a `CustomThemeId`, importa la paleta y el JPG e incorpora la entrada a `CUSTOM_THEMES`.

```ts
{
  id: "lago-boreal", label: "Lago Boreal", thumb: borealThumb, theme: borealTheme,
  Backdrop: lazy(() => import("./nocturnos/NightBackdrop").then((m) => ({ default: m.BorealBackdrop }))),
  Particles: NightParticles,
},
```

`src/components/settings/CustomThemeCards.tsx` genera la tarjeta automáticamente. Conserva `DEFAULT_CUSTOM_THEME` salvo petición expresa. Mantén estable el identificador porque también identifica los colores guardados.

**Para una familia nueva**, crea `src/themes/<id>/` siguiendo Luna o Tinta. En el `StandingTheme` usa `plugin` igual al identificador, `root: ""`, `args.overrideColorScheme` y `args.colors.inputs` del mismo modo. Define `colors.v` en 1, `label` y como mínimo `surface-0`, `text-primary` y `accent` en hexadecimal. Ajusta `backdrop.glass` y la sintaxis de código al modo. Importa el CSS desde el fondo y usa `lazy(() => import(...))` directamente si su exportación es por defecto.

## 3. Protege la lectura y la fluidez

- **Aísla la escena.** Usa una clase única, `aria-hidden`, `pointer-events: none` y el fondo fijo a `z-index: -10`. Limita los cambios de interfaz a `#root:has(.clase-de-la-escena)`. Usa `var(--bg-0)`, `var(--text-100)`, `var(--accent)` y `color-mix()` para que las ediciones de color sigan funcionando.
- **Adapta cada panel.** Respeta la barra superior y `--sidebar-width`. En el chat, `src/components/ChatPane.tsx` aporta `--chat-column` y `src/index.css` calcula `--veil-side`. Sigue `night.css` para encuadrar la imagen en `.mod-chat-veil::before` y sombrear la lectura en `::after`. Mantén las proporciones y funde los huecos con el fondo. Conserva el ancho del chat.
- **Anima solo los márgenes.** Si registras `Particles`, el chat ya las monta dentro del velo. Oculta la copia del fondo cuando exista `.mod-chat-veil`. Recorta cada lado a `var(--veil-side, 50%)`. Usa posiciones y fases estables como en `NightParticles.tsx`, con animaciones CSS de transformación y opacidad. Evita filtros animados a pantalla completa. Respeta la reducción de movimiento de Nyxs y prevé un fondo sólido para contraste alto o transparencia reducida.
- **Cuida la selección.** En Recientes, Idioma y Ayuda usa el fondo tintado, sin raya izquierda. Evita aplicar bordes o sombras laterales a `.sidebar-frame button.bg-bg-200`, que también alcanza filas de menú.

## 4. Comprueba el resultado

- Ejecuta `node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit` y `npm test -- src/components/settings/__tests__/customThemeColors.test.tsx`. Si cambias la selección o la persistencia, revisa también `e2e/tests/customThemes.spec.ts`. Los casos actuales cubren ejemplos concretos. Comprueba expresamente el nuevo tema.
- En la app de desarrollo, prueba la tarjeta en Ajustes › Apariencia, cambia fondo, texto y acento, restablece los colores y alterna con otro tema y con Ninguno. Si una sesión oculta el fondo, revisa `src/lib/mods/shownTheme.ts`. Un tema propio de la sesión tiene prioridad.
- Revisa inicio y conversación con mensajes largos, código y compositor, a ancho completo y con un panel abierto. Cambia entre Idioma y Ayuda mientras se anima el fondo. Comprueba legibilidad, recortes, fluidez y ausencia de partículas sobre el texto. Restaura la selección previa tras las pruebas.
- Muestra una captura real o una vista fiel con los textos y estilos de Nyxs. Indica qué verificaste y qué quedó sin probar.
