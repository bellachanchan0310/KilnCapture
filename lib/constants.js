/* Physical kiln-loading rules shared by the planner. All lengths in cm. */

export const IN = 2.54; // 1 inch in cm
export const POST_SIDE = IN; // 1" x 1" post footprint
export const POST_R = (POST_SIDE * Math.SQRT2) / 2; // bounding circle of square post
export const SHELF_T = IN; // 1" shelf
export const RES = 0.25; // raster nesting resolution, cm per grid cell
export const WALL_CLEAR = IN; // pots must stay 1" from the kiln wall (element damage)
export const BOTTOM_MIN = 4 * IN; // bottom layer reserves at least 4" of vertical space for tall pots
