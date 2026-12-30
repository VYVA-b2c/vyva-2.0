// Independent expectations. Deriving these from the UI catalogue would hide a dropped solution.
export const mockCustomers = [
  ["senior_living", "Senior communities", "acct_orchard_105", "Orchard Village"],
  ["post_discharge", "Hospital Discharge", "acct_river_319", "River Discharge Team"],
  ["home_care", "Home Care", "acct_maple_706", "Maple Home Visits"],
  ["assisted_living", "Assisted living", "acct_cedar_818", "Cedar Court Residence"],
  ["security_services", "Safety support", "acct_beacon_432", "Beacon Safety Services"],
  ["emergency_response", "Telecare & Response", "acct_harbour_923", "Harbour Response"],
] as const;

export const handoffs = mockCustomers.flatMap(([vertical, , accountId, accountName]) => {
  const account = { vertical, accountId, accountName };
  return [
    { ...account, label: "New customer", target: "/platform/accounts/new?product=" + vertical },
    { ...account, label: "New demo", target: "/platform/accounts/new?product=" + vertical + "&classification=demo" },
    { ...account, label: "Add workspace", target: "/platform/accounts/" + accountId + "?section=Workspace&addWorkspace=1&product=" + vertical },
  ];
});
