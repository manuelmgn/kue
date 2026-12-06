# Tareas pendientes (KUE)

## UX / UI y navegación

- [ ] **Mejorar la votación postconcierto**: revisar y mejorar la experiencia/flujo de valoración tras los conciertos.

## Plataformas y reproducción

- [ ] **Más links a plataformas y personalización en ajustes**: añadir más enlaces a plataformas musicales/externas y permitir en los ajustes que los usuarios puedan reordenar, ocultar o mostrar cada plataforma.
- [ ] **Reproducción integrada en la app**: integrar alguna plataforma para poder escuchar música sin salir de la aplicación.

## Refactorización y calidad del frontend

- [ ] **Extraer componentes UI y hooks compartidos**: crear `ExternalMusicLinks`, `ScoreBadge`, `CollaborationArtwork`, primitivos de formulario/layout (`FormField`, `TextInput`, `TextArea`, `Select`, `SectionHeader`, `StatusBanner`), el hook `useMediaQuery` y el hook `useDebouncedSave`.
- [ ] **Unificar listas de actuaciones entre `HomeView` y `FestivalHomeView`**: extraer un componente compartido para las secciones de _A continuación_ y _Valorados recientemente_, banner de error y apertura de `ArtistDrawer`.
- [ ] **Descomponer `ArtistDrawer`**: dividirlo en subcomponentes (`DrawerHero`, `EntryRatingSection`, `ArtistRatingCard`, `DiscographyShelf`, `FriendReviewsSection`, `LiveReviewSection`) y eliminar los IIFEs inline en JSX.
- [ ] **Descomponer `FestivalGroupPlanningView`**: separar tabla comparativa, vista móvil, gestor de agendas conjuntas y formularios/modales en `src/components/features/group-planning/`.
- [ ] **Descomponer vistas de administración y catálogo**: trocear `AdminDashboardView`, `AdminEditionEditorView` y `FestivalsView` en subcomponentes por pestaña, tarjeta y modal (y revisar vistas grandes como `AppShell`, `UserProfileView`, `SocialHubView` y `SettingsView`).
- [ ] **Limpiar patrones de React e inglés en código**: eliminar IIFEs inline en JSX, sustituir sincronizaciones de props con `useEffect` por estado derivado / `key` / `useOptimistic`, y pasar al inglés los identificadores y comentarios restantes (`FestivalCartelSkeleton`, `festivalCartelPath`, comentario en `LineupWorkspace`).
