// v2 UI strings – S6p (phone layout, spec §11). English only: `'area.key': 'English text'`.
// Polish comes in the translation phase; t() falls back to English (see ./index.ts).
export const PHONE = {
  // bottom navigation (exactly four destinations)
  'ph.nav': 'Main',
  'ph.nav.project': 'Project',
  'ph.nav.measure': 'Measure',
  'ph.nav.walk': '3D walkthrough',
  'ph.nav.comments': 'Comments',
  'ph.back': 'Back',
  'ph.backTo': 'Back to {name}',
  'ph.loading': 'Loading…',

  // projects
  'ph.projects.title': 'Your projects',
  'ph.projects.list': 'Projects',
  'ph.projects.none': 'No projects on this phone yet',
  'ph.projects.noneText': 'Start a project on a computer. Then you can view it, measure rooms and read comments here.',
  'ph.projects.parts': '{n} parts',
  'ph.projects.onePart': '1 part',
  'ph.projects.open': 'Open',
  'ph.projects.current': 'Open now',
  'ph.projects.measure': 'Measure a room',

  // project overview
  'ph.overview.stage': 'Stage {i} of {n}: {name}',
  'ph.overview.toFix': 'To fix: {n}',
  'ph.overview.noFix': 'Nothing to fix',
  'ph.overview.parts': 'Project parts',
  'ph.overview.noParts': 'This project has no parts yet. Add them on a computer, or measure a room.',
  'ph.overview.edit': 'Editing the project works on a computer or tablet. Here you can view it, measure, walk through it in 3D and read comments.',
  'ph.overview.measure': 'Measure a room',
  'ph.overview.share': 'Share project',
  'ph.overview.allProjects': 'All projects',
  'ph.overview.notFound': 'This project is not on this phone',
  'ph.overview.notFoundText': 'It may have been deleted, or it was made on another device. Open it on the computer where it was made.',
  'ph.overview.loadError': 'The project could not be opened',
  'ph.overview.loadErrorText': 'Try again, or open the project on a computer.',
  'ph.overview.retry': 'Try again',

  // part viewer
  'ph.viewer.line': 'Drawing works on a computer or tablet. Here you can measure, view and comment.',
  'ph.viewer.line3d': 'Drag to turn the house, pinch to zoom. Walking through the rooms is coming; drawing works on a computer or tablet.',
  'ph.viewer.measure': 'Measure',
  'ph.viewer.canvas': '{name}, view only',
  'ph.viewer.readOnly': 'View only on the phone. Drawing works on a computer or tablet.',
  'ph.sheet.label': 'Details of the selection',
  'ph.sheet.props': 'Properties',
  'ph.sheet.comments': 'Comments',
  'ph.sheet.noComments': 'No comments on this yet. Comments on elements are coming; until then, share the project and talk it through.',
  'ph.sheet.expand': 'Show more',
  'ph.sheet.collapse': 'Show less',
  'ph.sheet.close': 'Close details',
  'ph.sheet.selected': '{n} selected',
  'ph.sheet.announce': 'Selected: {name}. Its properties and comments are below the drawing.',

  // walkthrough
  'ph.walk.title': '3D walkthrough',
  'ph.walk.noProject': 'Open a project first',
  'ph.walk.noProjectText': 'The 3D walkthrough shows the house of the open project.',
  'ph.walk.noModel': 'No 3D model in this project yet',
  'ph.walk.noModelText': 'The 3D model is made from the floor plan. Add “Massing and roof” to the project on a computer, then walk through it here.',
  'ph.walk.pick': 'Which 3D model?',

  // comments
  'ph.comments.title': 'Comments',
  'ph.comments.none': 'No comments yet',
  'ph.comments.text': 'Comments on parts and elements will appear here. Until then, share the project so others can look at it.',
  'ph.comments.noProject': 'Open a project to see its comments',
  'ph.share': 'Share project',
  'ph.share.copied': 'Link copied. Paste it in a message.',
  'ph.share.failed': 'Could not copy the link. Copy it from the address bar.',

  // measure
  'ph.measure.none': 'Measuring is not available: no installed part type offers it.',

  // open on a computer
  'ph.desk.title': 'Open on a computer to edit',
  'ph.desk.text': '{what} works on a computer or tablet. On the phone you can view the project, measure, walk through it in 3D and read comments.',
  'ph.desk.instead': 'What you can do here',
  'ph.desk.view': 'View the project',
  'ph.desk.projects': 'Your projects',
  'ph.desk.send': 'Send this link to my computer',
  'ph.desk.copied': 'Link copied. Open it on your computer.',
  'ph.what.catalog': 'The catalog',
  'ph.what.settings': 'Settings',
  'ph.what.newPart': 'Adding a project part',
  'ph.what.deps': 'Dependencies',
  'ph.what.history': 'The project history',
  'ph.what.people': 'People and roles',
  'ph.what.projectSettings': 'Project settings',
  'ph.what.page': 'This page',
} as const;
