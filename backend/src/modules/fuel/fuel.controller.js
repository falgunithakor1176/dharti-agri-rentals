export function createFuelController({ fuelService }) {
  return {
    async getSummary(req, res) {
      res.status(200).json(await fuelService.getSummary(req.validatedQuery, req.auth));
    },
    async listSuppliers(req, res) {
      const opOnly =
        req.auth.roles.includes('OPERATOR') &&
        !req.auth.roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
      const result = await fuelService.listSuppliers(req.validatedQuery);
      if (opOnly) {
        res.status(200).json({
          suppliers: result.suppliers
            .filter((s) => s.isActive)
            .map((s) => ({ id: s.id, name: s.name, isActive: true })),
          pagination: result.pagination,
        });
        return;
      }
      res.status(200).json(result);
    },
    async createSupplier(req, res) {
      const supplier = await fuelService.createSupplier(req.validatedBody, req.auth.userId);
      res.status(201).json({ supplier });
    },
    async updateSupplier(req, res) {
      const supplier = await fuelService.updateSupplier(
        req.validatedParams.id,
        req.validatedBody,
        req.auth.userId
      );
      res.status(200).json({ supplier });
    },
    async deactivateSupplier(req, res) {
      const supplier = await fuelService.setSupplierActive(
        req.validatedParams.id,
        false,
        req.auth.userId
      );
      res.status(200).json({ supplier });
    },
    async reactivateSupplier(req, res) {
      const supplier = await fuelService.setSupplierActive(
        req.validatedParams.id,
        true,
        req.auth.userId
      );
      res.status(200).json({ supplier });
    },
    async listTanks(req, res) {
      res.status(200).json({ tanks: await fuelService.listTanks(req.auth) });
    },
    async listTankOptions(_req, res) {
      res.status(200).json({ tanks: await fuelService.listTankOptions() });
    },
    async createTank(req, res) {
      const tank = await fuelService.createTank(req.validatedBody, req.auth.userId);
      res.status(201).json({ tank });
    },
    async updateTank(req, res) {
      const tank = await fuelService.updateTank(
        req.validatedParams.id,
        req.validatedBody,
        req.auth.userId
      );
      res.status(200).json({ tank });
    },
    async deactivateTank(req, res) {
      const tank = await fuelService.deactivateTank(
        req.validatedParams.id,
        req.validatedBody,
        req.auth.userId
      );
      res.status(200).json({ tank });
    },
    async reactivateTank(req, res) {
      const tank = await fuelService.reactivateTank(req.validatedParams.id, req.auth.userId);
      res.status(200).json({ tank });
    },
    async listTankMovements(req, res) {
      res.status(200).json(
        await fuelService.listTankMovements(req.validatedParams.id, req.validatedQuery, req.auth)
      );
    },
    async createStockAdjustment(req, res) {
      const result = await fuelService.createStockAdjustment(
        req.validatedParams.id,
        req.validatedBody,
        req.auth.userId
      );
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    },
    async listPurchases(req, res) {
      res.status(200).json(await fuelService.listPurchases(req.validatedQuery, req.auth));
    },
    async createBulkPurchase(req, res) {
      const result = await fuelService.createBulkPurchase(req.validatedBody, req.auth);
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    },
    async markPurchasePaid(req, res) {
      const purchase = await fuelService.markPurchasePaid(
        req.validatedParams.id,
        req.validatedBody,
        req.auth
      );
      res.status(200).json({ purchase });
    },
    async reverseBulkPurchase(req, res) {
      const result = await fuelService.reverseBulkPurchase(
        req.validatedParams.id,
        req.validatedBody,
        req.auth
      );
      res.status(200).json(result);
    },
    async listEligibleEquipment(req, res) {
      res.status(200).json({
        equipment: await fuelService.listEligibleEquipment(req.validatedQuery, req.auth),
      });
    },
    async listFuelLogs(req, res) {
      res.status(200).json(await fuelService.listFuelLogs(req.validatedQuery, req.auth));
    },
    async getFuelLogById(req, res) {
      res.status(200).json({ log: await fuelService.getFuelLogById(req.validatedParams.id, req.auth) });
    },
    async createDepotIssue(req, res) {
      const result = await fuelService.createDepotIssue(req.validatedBody, req.auth);
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    },
    async createDirectRefuel(req, res) {
      const result = await fuelService.createDirectRefuel(req.validatedBody, req.auth);
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    },
    async reverseFuelLog(req, res) {
      const result = await fuelService.reverseFuelLog(
        req.validatedParams.id,
        req.validatedBody,
        req.auth
      );
      res.status(200).json(result);
    },
    async getConsumptionReport(req, res) {
      res.status(200).json(await fuelService.getConsumptionReport(req.validatedQuery, req.auth));
    },
  };
}
