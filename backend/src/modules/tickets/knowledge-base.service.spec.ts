import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { Prisma, UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { KnowledgeBaseService } from "./knowledge-base.service";

describe("KnowledgeBaseService article management", () => {
  const admin: AuthenticatedUser = {
    id: "admin-id",
    username: "admin",
    fullName: "Knowledge Admin",
    phone: null,
    department: null,
    role: UserRole.ADMIN,
    branch: null,
    managedBranches: [], permissions: ["knowledge.view", "knowledge.create", "knowledge.edit", "knowledge.delete"],
  };
  const manager: AuthenticatedUser = { ...admin, role: UserRole.MANAGER, permissions: ["knowledge.view", "knowledge.create"] };
  const article = {
    id: "article-id",
    title: "Existing title",
    problem: "Existing problem",
    solution: "Existing solution",
    keywords: "",
    authorName: "Original Author",
    lastEditedByName: admin.fullName,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-02T00:00:00Z"),
    attachments: [],
  };
  let updateArticle: jest.Mock;
  let deleteArticle: jest.Mock;
  let service: KnowledgeBaseService;

  const missingRecordError = () =>
    new Prisma.PrismaClientKnownRequestError("Record not found", {
      code: "P2025",
      clientVersion: "test",
    });

  beforeEach(() => {
    updateArticle = jest.fn().mockResolvedValue(article);
    deleteArticle = jest.fn().mockResolvedValue({ id: article.id });
    const prisma = {
      knowledgeArticle: { update: updateArticle, delete: deleteArticle },
    };
    service = new KnowledgeBaseService(prisma as unknown as PrismaService);
  });

  it("allows administrators to edit articles and records the editor", async () => {
    await expect(service.update(admin, article.id, {
      title: "  Updated title  ",
      problem: "  Updated problem  ",
      solution: "  Updated solution  ",
      keywords: "  updated  ",
    })).resolves.toEqual(article);

    expect(updateArticle).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: article.id },
      data: {
        title: "Updated title",
        problem: "Updated problem",
        solution: "Updated solution",
        keywords: "updated",
        lastEditedByName: admin.fullName,
      },
    }));
  });

  it("rejects users without edit/delete permission before editing or deleting", async () => {
    await expect(service.update(manager, article.id, { title: "Updated title" }))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.delete(manager, article.id))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(updateArticle).not.toHaveBeenCalled();
    expect(deleteArticle).not.toHaveBeenCalled();
  });

  it("deletes articles and reports missing records", async () => {
    await expect(service.delete(admin, article.id)).resolves.toEqual({ id: article.id });
    expect(deleteArticle).toHaveBeenCalledWith({
      where: { id: article.id },
      select: { id: true },
    });

    deleteArticle.mockRejectedValueOnce(missingRecordError());
    await expect(service.delete(admin, article.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("reports an article missing when an update races with deletion", async () => {
    updateArticle.mockRejectedValueOnce(missingRecordError());
    await expect(service.update(admin, article.id, { title: "Updated title" }))
      .rejects.toBeInstanceOf(NotFoundException);
  });
});
