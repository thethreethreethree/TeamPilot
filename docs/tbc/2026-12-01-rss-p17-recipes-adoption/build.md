# BUILD - Board recipes; adoption by deal; win rate said vs not

### Recipes (17a)
write-path: none (saving a recipe as a view uses the existing deal-views write).
read-path: BOARD_RECIPES are BoardFilters applied by filterDeals on the client.

### Adoption by deal and outcomes (17b, 17c)
write-path: none.
read-path: GET adoption-board?basis=deals reads remote_prospect_calls and remote_prospects_current through the caller's client; dealAdoption counts each deal with a counted call once (said if any call said it) and the win rate of closed deals said vs not, null under MIN_CLOSED_FOR_RATE.
