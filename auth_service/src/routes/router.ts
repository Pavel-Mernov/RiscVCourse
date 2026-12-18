import { Router } from "express";

import controller from '../controllers/controller'
import userController from "../controllers/userController";
import { authenticate, requireTeacher } from "../keycloak";

const router = Router()

router.post('/login', controller.login)
router.post('/logout', controller.logout)
router.post('/refresh', controller.refresh)
router.post('/register', userController.register)
router.post('/forgot-password', userController.forgotPassword)

router.get('/students', authenticate, requireTeacher, userController.getStudents)
router.post('/students', authenticate, requireTeacher, userController.addStudent)
router.get('/accounts', authenticate, requireTeacher, userController.listAccounts)
router.get('/users/:email', authenticate, userController.getUserByEmail)

export default router
