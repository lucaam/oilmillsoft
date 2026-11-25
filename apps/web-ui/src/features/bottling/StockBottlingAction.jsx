// "Confeziona" from the customer's deposit (docs/specs/amministrazione-sian-pacchetti.md §8.3
// "Richiesta", §8.5): the button `bottling-request-from-stock` that opens the new bottling
// request of this customer (formats x quantities, the expected litres, the preferred tank).
// Owner: ADM-3.
// Contract: { customer, user, balances, onChanged }
//   customer   the customer of the "Conto deposito" tab ({ id, customer_number })
//   balances   the deposit's tanks with their balance, as the statement gives them
//              ([{ tank_id, code, sian_code, balance_kg, balance_liters }], empty while it loads):
//              the preferred tank, the `no_stock` hint (the stock is checked again at the TL)
//   onChanged  after a request the server accepted (the statement does not change: a request
//              moves no oil)
// It is a cell of the actions EuiFlexGroup of CustomerStockPanel, next to
// `stock-statement-withdraw`: return an EuiFlexItem, or null. It decides its own visibility
// (can(user, 'bottling.write')).
// Today (F0): renders nothing.
export default function StockBottlingAction() {
  return null
}
