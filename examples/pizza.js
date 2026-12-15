// Pizza night, start to finish

let order = takeOrder()
let bill = addUp(order, "HALF")
let total = addTip(bill, 18)

print(receipt(order, total))

function takeOrder() {
  return [
    item("margherita", 2),
    item("garlic bread", 1),
    item("lemon soda", 3),
  ]
}

function addUp(order, code) {
  let sum = 0
  for (let line of order) {
    sum += linePrice(line, code)
  }
  return withTax(sum)
}

function addTip(bill, percent) {
  let tip = bill * percent / 100
  return cents(bill + tip)
}

function receipt(order, total) {
  let rows = order.map(row)
  rows.push("total  " + money(total))
  return rows.join("\n")
}

function item(name, qty) {
  return { name, qty, each: menu(name) }
}

function linePrice(line, code) {
  let full = line.each * line.qty
  return coupon(line, full, code)
}

function withTax(sum) {
  return cents(sum * 1.095)
}

function row(line) {
  return line.qty + " x " + line.name
}

function money(n) {
  return "$" + n.toFixed(2)
}

function menu(name) {
  const prices = {
    "margherita": 14,
    "garlic bread": 6,
    "lemon soda": 3.5,
  }
  return prices[name]
}

function coupon(line, full, code) {
  if (code !== "HALF") return full
  if (!isPizza(line)) return full
  return full / 2
}

function cents(n) {
  return Math.round(n * 100) / 100
}

function isPizza(line) {
  return line.name === "margherita"
}
